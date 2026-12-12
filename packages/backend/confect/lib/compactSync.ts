import { isNumber } from "effect/Predicate";

import type { toWire } from "../sync";
import type { SyncedTable, WireFields, WireValue } from "./syncTables";

type Row = ReturnType<typeof toWire>;
type Header = [
    seq: number,
    localId: string,
    deviceId: string,
    updatedAt: number,
    deletedAt: number | null,
    restoredAt: number | null,
];
export interface Block {
    table: SyncedTable;
    headers: Header[];
    columns: Record<string, WireValue | WireValue[]>;
}

const lossless = (value: WireValue) => !isNumber(value) || (Number.isFinite(value) && !Object.is(value, -0));

// Within one layout a scalar represents a constant column. Group by present fields so absent stays distinct from null.
export function compactRows(rows: Row[], compact?: boolean, transactions: Block[] = []) {
    if (!compact || (rows.length < 16 && !transactions.length)) {
        return { rows };
    }
    const plain = () => ({
        rows: transactions.length ? [...rows, ...blockRows(transactions)].sort((a, b) => a.seq - b.seq) : rows,
    });
    const groups = new Map<string, Row[]>();
    for (const row of rows) {
        const signature = JSON.stringify([row.table, Object.keys(row.fields)]);
        const group = groups.get(signature);
        if (group) {
            group.push(row);
        } else {
            groups.set(signature, [row]);
        }
    }
    const blocks: Block[] = [];
    for (const group of groups.values()) {
        const [first] = group;
        if (!first) {
            continue;
        }
        const headers: Header[] = [];
        for (const { seq, localId, deviceId, updatedAt, deletedAt, restoredAt } of group) {
            if (!lossless(seq) || !lossless(updatedAt) || !lossless(deletedAt) || !lossless(restoredAt)) {
                return plain();
            }
            headers.push([seq, localId, deviceId, updatedAt, deletedAt, restoredAt]);
        }
        const columns: Block["columns"] = {};
        for (const [name, initial] of Object.entries(first.fields)) {
            const values: WireValue[] = [];
            for (const row of group) {
                const value = row.fields[name];
                if (value === undefined || !lossless(value)) {
                    return plain();
                }
                values.push(value);
            }
            columns[name] = values.every((value) => value === initial) ? initial : values;
        }
        blocks.push({ table: first.table, headers, columns });
    }
    return { rows: [], packed: JSON.stringify([...blocks, ...transactions]) };
}

export function expandPage<Page extends { rows: readonly Row[]; packed?: string }>(page: Page) {
    const { packed, ...rest } = page;
    return packed === undefined ? rest : { ...rest, rows: expandRows(packed) };
}

export function expandRows(packed: string): Row[] {
    const blocks: Block[] = JSON.parse(packed);
    // Only nonempty pages are packed. A missing block would otherwise authorize advancing past unseen rows.
    if (!Array.isArray(blocks) || blocks.length === 0 || blocks.some(({ headers }) => !headers.length)) {
        throw new Error("Empty packed sync page");
    }
    return blockRows(blocks);
}

function blockRows(blocks: Block[]): Row[] {
    const rows: Row[] = [];
    for (const { table, columns, headers } of blocks) {
        // Allocate the whole layout at once. Only the variable columns need a per-row assignment.
        const columnsByRow: [string, WireValue[]][] = [];
        const template = Object.fromEntries(
            Object.entries(columns).map(([key, column]): [string, WireValue] => {
                if (key === "__proto__" || (Array.isArray(column) && column.length !== headers.length)) {
                    throw new Error("Invalid sync column");
                }
                if (Array.isArray(column)) {
                    columnsByRow.push([key, column]);
                    return [key, null];
                }
                return [key, column];
            })
        );
        for (const [i, [seq, localId, deviceId, updatedAt, deletedAt, restoredAt]] of headers.entries()) {
            const record: WireFields = { ...template };
            for (const [key, values] of columnsByRow) {
                const value = values[i];
                if (value === undefined) {
                    throw new Error("Missing sync value");
                }
                record[key] = value;
            }
            rows.push({ deletedAt, deviceId, fields: record, localId, restoredAt, seq, table, updatedAt });
        }
    }
    return rows.sort((a, b) => a.seq - b.seq);
}
