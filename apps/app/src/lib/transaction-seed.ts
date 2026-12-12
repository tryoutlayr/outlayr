import { createSerializationAdapter } from "@tanstack/react-router";
import { isBoolean, isNumber, isObject, isString } from "effect/Predicate";

import { isSavedCursor } from "./ledger-sync";
import type { Seeded } from "./ledger-sync";

type Field = string | number | boolean | null;
interface Row {
    key: string;
    value: Record<string, Field>;
}
interface Chunk {
    collectionId: "ledger.transactions";
    rows: Row[];
    syncMeta: { cursor: number; seeded?: Seeded; historyDigest?: string };
}
type Layout = Record<string, Field | Field[] | { source: "key" | "updatedAt" }>;
interface Packed {
    layouts: Layout[];
    rows: [string, number][];
}

const packedSeeds = new WeakMap<Row["value"], { rows: Row[]; data: string }>();

// Older records may lack optional columns. Each distinct field list gets its own index, preserving absent vs null.
function pack(rows: Row[]) {
    const first = rows[0]?.value;
    const saved = first && packedSeeds.get(first);
    if (
        saved &&
        saved.rows.length === rows.length &&
        rows.every(({ key, value }, i) => saved.rows[i]?.value === value && saved.rows[i]?.key === key)
    ) {
        return saved.data;
    }
    const groups = new Map<string, { index: number; columns: Record<string, Field[]> }>();
    const packed: Packed = { layouts: [], rows: [] };
    let previous: { keys: string[]; group: NonNullable<ReturnType<typeof groups.get>> } | undefined;
    let derived = true;
    for (const { key, value } of rows) {
        const keys = Object.keys(value);
        const prior = previous;
        derived &&= value._id === key && value.localId === key && value._creationTime === value.updatedAt;
        let group = prior?.group;
        if (
            !prior ||
            !group ||
            keys.length !== prior.keys.length ||
            keys.some((name, index) => name !== prior.keys[index])
        ) {
            const signature = JSON.stringify(keys);
            if (keys.includes("__proto__")) {
                return rows;
            }
            group = groups.get(signature) ?? {
                index: groups.size,
                columns: Object.fromEntries(keys.map((name) => [name, []])),
            };
            groups.set(signature, group);
            previous = { keys, group };
        }
        for (const name of keys) {
            const field = value[name];
            if (
                field !== null &&
                !isString(field) &&
                !isBoolean(field) &&
                !(isNumber(field) && Number.isFinite(field) && !Object.is(field, -0))
            ) {
                return rows;
            }
            group.columns[name]?.push(field);
        }
        packed.rows.push([key, group.index]);
    }
    for (const { columns } of groups.values()) {
        const layout: Layout = {};
        for (const [name, values] of Object.entries(columns)) {
            if (derived && (name === "_id" || name === "localId" || name === "_creationTime")) {
                layout[name] = { source: name === "_creationTime" ? "updatedAt" : "key" };
                continue;
            }
            const [firstValue] = values;
            layout[name] = firstValue !== undefined && values.every((v) => v === firstValue) ? firstValue : values;
        }
        packed.layouts.push(layout);
    }
    const data = JSON.stringify(packed);
    if (first) {
        packedSeeds.set(first, { rows, data });
    }
    return data;
}

function unpack(data: string | Row[]): Row[] {
    if (!isString(data)) {
        return data;
    }
    const { layouts, rows }: Packed = JSON.parse(data);
    const groups = layouts.map((layout) => ({ fields: Object.entries(layout), next: 0, updatedAt: layout.updatedAt }));
    return rows.map(([key, index]) => {
        const group = groups[index];
        if (!group) {
            throw new Error("Invalid transaction seed");
        }
        const value: Record<string, Field> = {};
        for (const [field, column] of group.fields) {
            let source: Layout[string] | undefined = column;
            if (isObject(column) && !Array.isArray(column)) {
                source = column.source === "key" ? key : group.updatedAt;
            }
            const cell = Array.isArray(source) ? source[group.next] : source;
            if (cell === undefined || isObject(cell) || field === "__proto__") {
                throw new Error("Invalid transaction field");
            }
            value[field] = cell;
        }
        group.next += 1;
        return { key, value };
    });
}

export const transactionSeed = createSerializationAdapter({
    key: "outlayr-transactions",
    test: (chunk): chunk is Chunk =>
        isObject(chunk) &&
        chunk.collectionId === "ledger.transactions" &&
        isSavedCursor(chunk.syncMeta) &&
        Array.isArray(chunk.rows) &&
        chunk.rows.length > 0 &&
        chunk.rows.every(
            (row) => isObject(row) && isString(row.key) && Object.keys(row).length === 2 && isObject(row.value)
        ),
    toSerializable: ({ rows, ...chunk }) => ({ ...chunk, data: chunk.syncMeta.historyDigest ? [] : pack(rows) }),
    fromSerializable: ({ data, ...chunk }) => ({ ...chunk, rows: unpack(data) }),
});
