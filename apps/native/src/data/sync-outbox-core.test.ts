import { asc, sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import type { Database } from "@/db/client";
import { accounts, categories, outbox, transactions } from "@/db/schema";
import { migratedDatabase, storeMetaText, transactionalDatabase } from "@/db/test-database";

import { CorruptMetaError, Meta } from "./app-meta-core";
import { META_NAMES } from "./app-meta-registry";
import { drainOutbox } from "./sync-engine-core";
import type { PushFn } from "./sync-engine-core";
import {
    enableSyncForAccount,
    endSync,
    enqueueAllForSync,
    getOrCreateDeviceId,
    getSyncCursor,
    isSyncEnabled,
    outboxPendingCount,
    setSyncCursor,
    setSyncEnabled,
} from "./sync-outbox-core";

async function addTransaction(db: Database, id: string): Promise<void> {
    await db.insert(transactions).values({
        amount: 1,
        date: new Date(1),
        day: new Date(1),
        id,
        income: false,
        month: new Date(1),
        updatedAt: new Date(1),
    });
}

describe("sync device identity", () => {
    let db: Database;

    beforeEach(() => {
        db = migratedDatabase();
    });

    it("mints a device id once and keeps it", async () => {
        const first = await Effect.runPromise(getOrCreateDeviceId(db));

        expect(first).toMatch(/^[0-9a-f-]{36}$/);
        await expect(Effect.runPromise(getOrCreateDeviceId(db))).resolves.toBe(first);
        await expect(Effect.runPromise(Meta.get(db, "syncDeviceId"))).resolves.toBe(first);
    });

    it("never queues the device id for replication", async () => {
        await Effect.runPromise(setSyncEnabled(db, true));
        await Effect.runPromise(getOrCreateDeviceId(db));

        await expect(Effect.runPromise(outboxPendingCount(db))).resolves.toBe(0);
    });
});

describe("sync cursor", () => {
    let db: Database;

    beforeEach(() => {
        db = migratedDatabase();
    });

    it("fails one pass on a corrupt cursor, then pulls again from zero", async () => {
        storeMetaText(db, "syncCursor", "not-a-number");

        await expect(Effect.runPromise(Effect.flip(getSyncCursor(db)))).resolves.toMatchObject({
            cause: expect.any(CorruptMetaError),
        });
        await expect(Effect.runPromise(getSyncCursor(db))).resolves.toBe(0);
    });

    it("never queues the cursor for replication", async () => {
        await Effect.runPromise(setSyncEnabled(db, true));
        await Effect.runPromise(setSyncCursor(db, 7));

        await expect(Effect.runPromise(outboxPendingCount(db))).resolves.toBe(0);
    });
});

describe("the sync gate", () => {
    let db: Database;

    beforeEach(() => {
        db = migratedDatabase();
    });

    it("is off until something turns it on", async () => {
        await expect(Effect.runPromise(isSyncEnabled(db))).resolves.toBe(false);

        await addTransaction(db, "t1");

        await expect(Effect.runPromise(outboxPendingCount(db))).resolves.toBe(0);
    });

    it("queues writes once it is on", async () => {
        await Effect.runPromise(setSyncEnabled(db, true));

        await expect(Effect.runPromise(isSyncEnabled(db))).resolves.toBe(true);

        await addTransaction(db, "t1");

        await expect(Effect.runPromise(outboxPendingCount(db))).resolves.toBe(1);
    });

    it("keeps what waits when it is turned off, and sends none of it until it is back on", async () => {
        const sent: string[] = [];
        const push: PushFn = ({ rows }) =>
            Effect.sync(() => {
                sent.push(...rows.map((row) => row.localId));
                return { accepted: rows.length, nextSeq: 1, skipped: 0 };
            });
        await Effect.runPromise(enableSyncForAccount(db, "ana"));
        await Effect.runPromise(Meta.set(db, "ledgerAdoption", "ana"));
        await addTransaction(db, "before");

        await Effect.runPromise(setSyncEnabled(db, false));
        await addTransaction(db, "while-off");
        await Effect.runPromise(drainOutbox(db, push));
        expect(sent).toStrictEqual([]);

        await Effect.runPromise(setSyncEnabled(db, true));
        await Effect.runPromise(drainOutbox(db, push));
        expect(sent).toStrictEqual(["before", "while-off"]);
    });

    it("leaves nothing waiting for an account that is deleted", async () => {
        await Effect.runPromise(enableSyncForAccount(db, "ana"));
        await Effect.runPromise(Meta.set(db, "ledgerAdoption", "ana"));
        await addTransaction(db, "before");

        await Effect.runPromise(endSync(db));
        await addTransaction(db, "after");

        await expect(Effect.runPromise(outboxPendingCount(db))).resolves.toBe(0);
    });
});

describe("enqueueAllForSync", () => {
    let db: Database;

    beforeEach(() => {
        db = transactionalDatabase();
    });

    it("queues rows written before the gate opened, tombstones included", async () => {
        await addTransaction(db, "t1");
        await db.insert(transactions).values({
            amount: 0,
            date: new Date(1),
            day: new Date(1),
            deletedAt: new Date(2),
            id: "gone",
            income: false,
            month: new Date(1),
            updatedAt: new Date(1),
        });
        await db.insert(categories).values({ id: "c1", updatedAt: new Date(1) });
        await db.insert(accounts).values({
            currency: "USD",
            dateCreated: new Date(1),
            id: "a1",
            initialBalanceDate: new Date(1),
            name: "Checking",
            updatedAt: new Date(1),
        });

        await Effect.runPromise(setSyncEnabled(db, true));
        await Effect.runPromise(enqueueAllForSync(db));

        await expect(Effect.runPromise(outboxPendingCount(db))).resolves.toBe(4);
    });

    it("re-queues pending rows in restore order and leaves unrelated pointers alone", async () => {
        await db.insert(categories).values({ id: "same", updatedAt: new Date(1) });
        await Effect.runPromise(setSyncEnabled(db, true));
        await addTransaction(db, "same");
        const missing = { enqueuedAt: new Date(1), localId: "missing", seq: 7, tableName: "transactions" };
        await db.insert(outbox).values(missing);

        await Effect.runPromise(enqueueAllForSync(db));

        const queued = await db.select().from(outbox).orderBy(asc(outbox.seq));
        expect(queued).toStrictEqual([
            missing,
            { enqueuedAt: expect.any(Date), localId: "same", seq: 8, tableName: "categories" },
            { enqueuedAt: queued[1]?.enqueuedAt, localId: "same", seq: 9, tableName: "transactions" },
        ]);
    });

    it("restores pending sequences if a later table fails to enqueue", async () => {
        await Effect.runPromise(setSyncEnabled(db, true));
        await db.insert(categories).values({ id: "c1", updatedAt: new Date(1) });
        await addTransaction(db, "t1");
        const before = await db.select().from(outbox).orderBy(asc(outbox.seq));
        db.run(sql`CREATE TRIGGER fail_enqueue BEFORE INSERT ON outbox WHEN NEW.tableName = 'transactions'
            BEGIN SELECT RAISE(ABORT, 'queue unavailable'); END`);

        const failure = await Effect.runPromise(Effect.flip(enqueueAllForSync(db)));

        expect(failure.step).toBe("enqueue");
        await expect(db.select().from(outbox).orderBy(asc(outbox.seq))).resolves.toStrictEqual(before);
    });

    it("queues only account-scoped meta keys", async () => {
        for (const key of META_NAMES) {
            storeMetaText(db, key, "x");
        }

        await Effect.runPromise(enqueueAllForSync(db));

        await expect(Effect.runPromise(outboxPendingCount(db))).resolves.toBe(Meta.syncedNames.length);
    });

    it("queues a ledger larger than one insert can bind", async () => {
        for (let i = 0; i < 420; i += 1) {
            await addTransaction(db, `t${i}`);
        }

        await Effect.runPromise(enqueueAllForSync(db));

        await expect(Effect.runPromise(outboxPendingCount(db))).resolves.toBe(420);
    });
});
