import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { useSyncExternalStore } from "react";

import { scopedList } from "@/lib/scoped-list";

export const ImportSource = Schema.Literals([
    "csv",
    "pdf",
    "notion",
    "moneyManager",
    "tuCaja",
    "bluecoins",
    "moneyPro",
    "churupitos",
]);
export type ImportSource = typeof ImportSource.Type;

const Statement = Schema.Struct({ end: Schema.Number, start: Schema.Number });

export const ImportRecord = Schema.Struct({
    /** The accounts the entries went into, so the list can name them. */
    accountIds: Schema.Array(Schema.String),
    at: Schema.Number,
    createdAccountIds: Schema.Array(Schema.String),
    createdCategoryIds: Schema.Array(Schema.String),
    currency: Schema.String,
    duplicates: Schema.Number,
    entryIds: Schema.Array(Schema.String),
    id: Schema.String,
    in: Schema.Number,
    inCount: Schema.Number,
    name: Schema.String,
    out: Schema.Number,
    outCount: Schema.Number,
    /** A repair commit that has not settled true: Undo cannot see the rows it may have landed. */
    repairPending: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
    source: ImportSource,
    statement: Schema.NullOr(Statement),
    transferIds: Schema.Array(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed<readonly string[]>([]))),
    /** An undo whose commit has not settled: no other import may be undone until it does. */
    undoPending: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
    undoneAt: Schema.NullOr(Schema.Number),
});
export type ImportRecord = typeof ImportRecord.Type;

const KEY = "outlayr.imports.v1";
const NONE: readonly ImportRecord[] = [];

function storeFor(userId: string) {
    const { commit, snapshot, subscribe } = scopedList(`${KEY}:${userId}`, ImportRecord, NONE);
    return {
        add: (record: ImportRecord) => commit([record, ...snapshot().filter((row) => row.id !== record.id)]),
        change: (id: string, change: Partial<ImportRecord>) =>
            commit(snapshot().map((row) => (row.id === id ? { ...row, ...change } : row))),
        forget: (id: string) => commit(snapshot().filter((row) => row.id !== id)),
        snapshot,
        subscribe,
    };
}

export type ImportStore = ReturnType<typeof storeFor>;

const stores = new Map<string, ImportStore>();

/** History lives in this browser, per account, the way the phone keeps its last import on the device. */
export function importStore(userId: string): ImportStore {
    const store = stores.get(userId) ?? storeFor(userId);
    stores.set(userId, store);
    return store;
}

const serverSnapshot = () => NONE;

export function useImportHistory(store: ImportStore | null) {
    const subscribe = (listener: () => void) => store?.subscribe(listener) ?? (() => undefined);
    return useSyncExternalStore(subscribe, store?.snapshot ?? serverSnapshot, serverSnapshot);
}

/** Only the newest import that still stands can be undone: anything older may be built on by what came after. */
export const undoable = (records: readonly ImportRecord[]) => {
    // An undo still being pushed holds rows in flight, so no other import can go back until it settles.
    if (records.some((row) => row.undoPending)) {
        return null;
    }
    const latest = records.find((row) => row.undoneAt === null) ?? null;
    // A repair that has not settled true may hold rows the browser has not synced yet, so Undo would miss them.
    return latest !== null && !latest.repairPending ? latest : null;
};
