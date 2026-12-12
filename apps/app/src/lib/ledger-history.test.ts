import { DbClient } from "@tanstack/react-db";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { ledgerDependencies } from "./db";
import { ledgerBooks, ledgerSeed, ledgerSync, preloadLedger, syncedTableNames } from "./ledger-db";
import { keepHistory, restoreTransactions, transactionDigest } from "./ledger-history";
import { lightSince } from "./ledger-window";
import { fakeConvex, pulled } from "./test-convex";

const storage = vi.hoisted(() => new Map<string, string>());
vi.mock("./ledger-vault", () => ({
    readLedgerCopy: async (key: string) => storage.get(key) ?? null,
    saveLedgerCopy: async (key: string, text: string) => {
        storage.set(key, text);
        return true;
    },
}));

const old = pulled("transactions", "old", 1);
const changed = pulled("transactions", "edited", 2, { fields: { date: 200, note: "prior" } });
const removed = pulled("transactions", "removed", 3);
const initial = [old, changed, removed];
const current = [
    old,
    pulled("transactions", "edited", 4, { fields: { note: "new" } }),
    pulled("transactions", "removed", 5, { deletedAt: 1 }),
];

async function visit(server: Parameters<typeof fakeConvex>[0], profile: string | null = null) {
    const convex = fakeConvex(server);
    const db = new DbClient(ledgerDependencies(convex, profile));
    const seed = { tables: syncedTableNames().filter((t) => t !== "transactionTags"), through: 5, since: 100 };
    db.hydrate({ collections: ledgerSeed([], 0, [], seed, "session") });
    await preloadLedger(db);
    await ledgerSync(db).landed();
    return { convex, db };
}

describe("returning to a recent ledger", () => {
    let hint: string;

    beforeEach(async () => {
        hint = "";
        vi.stubGlobal("window", {
            cookieStore: {
                set: async ({ value }: { value: string }) => {
                    hint = value;
                },
            },
        });
        storage.clear();
        const db = new DbClient(ledgerDependencies(fakeConvex({ rows: initial })));
        await preloadLedger(db);
        await keepHistory(db, "session", 3);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("keeps the Transactions window and older schedules available after restoring Accounts", async () => {
        const now = Date.now();
        const schedule = pulled("transactions", "rent", 1, { fields: { date: 0, recurringType: 1 } });
        const middle = pulled("transactions", "middle", 2, { fields: { date: lightSince("/accounts", now) } });
        const latest = pulled("transactions", "latest", 3, { fields: { date: now } });
        const rows = [schedule, middle, latest];
        const makeDb = () => new DbClient(ledgerDependencies(fakeConvex({ rows })));
        const source = makeDb();
        await preloadLedger(source);
        await keepHistory(source, "session", 3);
        const tables = syncedTableNames().filter((table) => table !== "transactionTags");
        for (const path of ["/accounts", "/transactions"] as const) {
            const seed = { since: lightSince(path, now), tables, through: 3 };
            const collections = ledgerSeed(path === "/accounts" ? rows : [schedule, latest], 0, [], seed, "session");
            const chunk = collections.find((c) => c.collectionId === "ledger.transactions");
            if (!chunk) {
                throw new Error("Missing transaction seed");
            }
            const historyDigest = await transactionDigest("session", chunk.rows);
            expect(hint.split(".")).toContain(historyDigest);
            hint = "";
            chunk.rows = [];
            chunk.syncMeta = { cursor: 0, seeded: seed, historyDigest };
            const db = makeDb();
            await restoreTransactions(db, { collections });
            db.hydrate({ collections });
            expect(
                ledgerBooks(db)
                    .transactions.map((row) => row.localId)
                    .toSorted()
            ).toStrictEqual(["latest", "middle", "rent"]);
        }
    });

    it("restores older entries and applies edits and tombstones from the saved cursor", async () => {
        const { db, convex } = await visit({ rows: current });
        expect(convex.pulls).toStrictEqual([3, 5]);
        expect(
            ledgerBooks(db)
                .transactions.map((row) => row.note)
                .toSorted()
        ).toStrictEqual(["entry old", "new"]);
        expect(ledgerSync(db).syncedThrough()).toBe(5);
    });

    it("falls back to a full pull if a deletion may still be on the next page", async () => {
        const { db } = await visit({ rows: current, pageSize: 1 });
        expect(
            ledgerBooks(db)
                .transactions.map((row) => row.note)
                .toSorted()
        ).toStrictEqual(["entry old", "new"]);
    });

    it.each([3, 4])("only restores historical rows before sync at the exact server sequence (%i)", async (through) => {
        const seed = { tables: syncedTableNames().filter((t) => t !== "transactionTags"), through, since: 100 };
        const collections = ledgerSeed([changed], 0, [], seed, "session");
        const chunk = collections.find((c) => c.collectionId === "ledger.transactions");
        if (!chunk) {
            throw new Error("Missing transaction seed");
        }
        const historyDigest = await transactionDigest("session", chunk.rows);
        chunk.syncMeta = { cursor: 0, seeded: seed, historyDigest };
        chunk.rows = [];
        const deleted = pulled("transactions", "removed", 4, { deletedAt: 1 });
        const db = new DbClient(ledgerDependencies(fakeConvex({ rows: [old, changed, deleted] })));
        await restoreTransactions(db, { collections });
        db.hydrate({ collections });
        const ids = () =>
            ledgerBooks(db)
                .transactions.map((row) => row.localId)
                .toSorted();
        expect(ids()).toStrictEqual(through === 3 ? ["edited", "old", "removed"] : ["edited"]);
        await preloadLedger(db);
        await ledgerSync(db).landed();
        expect(ids()).toStrictEqual(["edited", "old"]);
    });

    it("never exposes a personal entry in another profile", async () => {
        const { db } = await visit({ rows: [pulled("transactions", "work", 5)] }, "work");
        expect(ledgerBooks(db).transactions.map((row) => row.localId)).toStrictEqual(["work"]);
    });

    it("recovers through a full pull when the saved copy is damaged", async () => {
        storage.set("session", "{");
        const { db } = await visit({ rows: current });
        expect(
            ledgerBooks(db)
                .transactions.map((row) => row.note)
                .toSorted()
        ).toStrictEqual(["entry old", "new"]);
    });

    it("rejects a revoked session before replaying its history", async () => {
        await expect(visit({ refusal: new ConvexError("Signed out") })).rejects.toBeInstanceOf(ConvexError);
    });
});
