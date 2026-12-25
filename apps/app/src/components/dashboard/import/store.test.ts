import { describe, expect, it, vi } from "vite-plus/test";

import { importStore, undoable } from "./store";
import type { ImportRecord } from "./store";

const record = (id: string, patch: Partial<ImportRecord> = {}): ImportRecord => ({
    accountIds: ["checking"],
    at: 1,
    createdAccountIds: [],
    createdCategoryIds: [],
    currency: "USD",
    duplicates: 0,
    entryIds: [`${id}-entry`],
    id,
    in: 0,
    inCount: 0,
    name: `${id}.csv`,
    out: 3,
    outCount: 1,
    repairPending: false,
    source: "csv",
    statement: null,
    transferIds: [],
    undoPending: false,
    undoneAt: null,
    ...patch,
});

it("keeps legacy imports beside broken rows and reports a failed undo write", () => {
    const legacy = { ...record("old"), repairPending: undefined, transferIds: undefined, undoPending: undefined };
    vi.stubGlobal("localStorage", {
        getItem: (key: string) => (key === "outlayr.imports.v1:reader" ? JSON.stringify([{}, legacy]) : null),
        setItem: () => {
            throw new DOMException("Quota exceeded", "QuotaExceededError");
        },
    });
    try {
        const store = importStore("reader");
        expect(store.snapshot()).toStrictEqual([record("old")]);
        expect(store.change("old", { undoPending: true })).toBe(false);
        expect(undoable(store.snapshot())).toBeNull();
    } finally {
        vi.unstubAllGlobals();
    }
});

describe("undoable", () => {
    it("hides a repair the server may have accepted without the browser seeing it", () => {
        expect(undoable([record("repair", { repairPending: true }), record("done")])).toBeNull();
    });

    it("hides every import while an undo is still being pushed", () => {
        expect(undoable([record("newest", { undoneAt: 1, undoPending: true }), record("older")])).toBeNull();
    });
});
