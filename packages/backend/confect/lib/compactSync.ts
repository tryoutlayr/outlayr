import { isBoolean, isNumber, isObject, isString } from "effect/Predicate";

import type { toWire } from "../sync";
import type { SyncedTable, WireFields, WireValue } from "./syncTables";

// A page reads about `limit` rows, but a log with wide seq gaps can read up to `limit` from every table and pass
// Convex's 32,000 document reads at this size. Only the web server asks for it, and it falls back when refused.
export const PULL_PAGE_MAX = 5000;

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

type Column = WireValue | WireValue[] | { dict: WireValue[]; indices: number[] } | { delta: number[] };

interface DenseBlock {
    table: SyncedTable;
    count: number;
    headers: Column[];
    columns: Record<string, Column>;
}

const lossless = (value: WireValue) => !isNumber(value) || (Number.isFinite(value) && !Object.is(value, -0));
const isValue = (value: Column | undefined): value is WireValue =>
    value === null || isString(value) || isBoolean(value) || (isNumber(value) && lossless(value));

function encodeColumn(values: WireValue | WireValue[]): Column {
    if (!Array.isArray(values)) {
        return values;
    }
    const [first] = values;
    if (first !== undefined && values.every((value) => value === first)) {
        return first;
    }

    const dictionary = new Map<WireValue, number>();
    const indices: number[] = [];
    const delta: number[] = [];
    let previous = 0;
    for (const value of values) {
        let index = dictionary.get(value);
        if (index === undefined) {
            index = dictionary.size;
            dictionary.set(value, index);
        }
        indices.push(index);
        if (isNumber(value) && Number.isSafeInteger(value) && Number.isSafeInteger(value - previous)) {
            delta.push(value - previous);
            previous = value;
        }
    }
    let best: Column = values;
    if (delta.length === values.length && JSON.stringify({ delta }).length < JSON.stringify(values).length) {
        best = { delta };
    }
    if (dictionary.size < values.length) {
        const candidate = { dict: [...dictionary.keys()], indices };
        const encoder = new TextEncoder();
        if (encoder.encode(JSON.stringify(candidate)).length < encoder.encode(JSON.stringify(best)).length) {
            return candidate;
        }
    }
    return best;
}

function denseBlock({ table, headers, columns }: Block): DenseBlock {
    const positions = [0, 1, 2, 3, 4, 5] as const;
    return {
        table,
        count: headers.length,
        headers: positions.map((index) => encodeColumn(headers.map((header) => header[index]))),
        columns: Object.fromEntries(Object.entries(columns).map(([key, column]) => [key, encodeColumn(column)])),
    };
}

// Group by present fields so absent stays distinct from null.
export function compactRows(rows: Row[], compact?: boolean | 2, transactions: Block[] = []) {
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
            if (name === "__proto__") {
                throw new Error("Invalid sync column");
            }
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
    blocks.push(...transactions);
    return {
        rows: [],
        packed: JSON.stringify(compact === 2 ? { version: 2, blocks: blocks.map(denseBlock) } : blocks),
    };
}

export function expandPage<Page extends { rows: readonly Row[]; packed?: string }>(page: Page) {
    const { packed, ...rest } = page;
    return packed === undefined ? rest : { ...rest, rows: expandRows(packed) };
}

function decodeColumn(column: Column, count: number) {
    if (isValue(column) || Array.isArray(column)) {
        return column;
    }
    if ("delta" in column && Array.isArray(column.delta) && column.delta.length === count) {
        let value = 0;
        return column.delta.map((step) => {
            if (!Number.isSafeInteger(step) || !Number.isSafeInteger(value + step)) {
                throw new TypeError("Invalid sync delta");
            }
            value += step;
            return value;
        });
    }
    if (
        "dict" in column &&
        Array.isArray(column.dict) &&
        Array.isArray(column.indices) &&
        column.indices.length === count
    ) {
        return column.indices.map((index) => {
            const value = column.dict[index];
            if (!Number.isInteger(index) || value === undefined) {
                throw new Error("Invalid sync dictionary index");
            }
            return value;
        });
    }
    throw new Error("Invalid sync column");
}

function checkHeader(values: (WireValue | undefined)[]): asserts values is Header {
    const [seq, localId, deviceId, updatedAt, deletedAt, restoredAt] = values;
    if (
        values.length !== 6 ||
        !isNumber(seq) ||
        !isString(localId) ||
        !isString(deviceId) ||
        !isNumber(updatedAt) ||
        !(deletedAt === null || isNumber(deletedAt)) ||
        !(restoredAt === null || isNumber(restoredAt))
    ) {
        throw new Error("Invalid sync header");
    }
}

function expandBlock({ table, count, headers, columns }: DenseBlock) {
    if (!Number.isInteger(count) || count < 1 || count > PULL_PAGE_MAX || !isObject(columns) || headers.length !== 6) {
        throw new Error("Invalid sync block");
    }
    const parts = headers.map((column) => decodeColumn(column, count));
    if (parts.some((part) => Array.isArray(part) && part.length !== count)) {
        throw new Error("Invalid sync header length");
    }
    return {
        table,
        headers: Array.from({ length: count }, (_, index) =>
            parts.map((part) => (Array.isArray(part) ? part[index] : part))
        ),
        columns: Object.fromEntries(Object.entries(columns).map(([key, column]) => [key, decodeColumn(column, count)])),
    };
}

export function expandRows(packed: string): Row[] {
    const page: Block[] | { version: number; blocks: DenseBlock[] } = JSON.parse(packed);
    if (Array.isArray(page)) {
        return blockRows(page);
    }
    if (page.version !== 2 || !Array.isArray(page.blocks)) {
        throw new Error("Unknown packed sync layout");
    }
    return blockRows(page.blocks.map(expandBlock));
}

function blockRows(blocks: (Block | ReturnType<typeof expandBlock>)[]): Row[] {
    // A missing block would otherwise authorize advancing past unseen rows.
    if (!blocks.length) {
        throw new Error("Empty packed sync page");
    }
    const rows: Row[] = [];
    for (const { table, columns, headers } of blocks) {
        if (!isString(table) || !Array.isArray(headers) || !headers.length || !isObject(columns)) {
            throw new Error("Invalid sync block");
        }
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
                if (!isValue(column)) {
                    throw new Error("Invalid sync value");
                }
                return [key, column];
            })
        );
        for (const [i, header] of headers.entries()) {
            checkHeader(header);
            const [seq, localId, deviceId, updatedAt, deletedAt, restoredAt] = header;
            const record: WireFields = { ...template };
            for (const [key, values] of columnsByRow) {
                const value = values[i];
                if (!isValue(value)) {
                    throw new Error("Missing sync value");
                }
                record[key] = value;
            }
            rows.push({ deletedAt, deviceId, fields: record, localId, restoredAt, seq, table, updatedAt });
        }
    }
    return rows.sort((a, b) => a.seq - b.seq);
}
