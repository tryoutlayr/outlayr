import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { accountLedgerState, discardAccountLedger, replaceLocalFromAccount } from "@/data/adoption-engine-core";
import { Meta } from "@/data/app-meta-core";
import { seedCategories } from "@/data/categories-core";
import { adoptedAccount } from "@/data/ledger-adoption";
import type { AdoptionEngine } from "@/data/ledger-adoption";
import type { PulledRow, PullFn } from "@/data/sync-engine-core";
import { isSyncEnabled } from "@/data/sync-outbox-core";
import type { Database } from "@/db/client";
import { outbox, transactions } from "@/db/schema";
import { migratedDatabase, transactionalDatabase } from "@/db/test-database";
import { choiceActions } from "@/domain/ledger-adoption";
import { appRuntime } from "@/lib/runtime";

let mockEngine: AdoptionEngine | null = null;
vi.mock("@/lib/adoption-engine", () => ({ adoptionEngine: () => mockEngine }));
let mockRegistry: Database;
vi.mock("@/data/profile-registry", () => ({ profileRegistry: () => mockRegistry }));
let mockProfile: string | undefined;
vi.mock("@/lib/active-profile", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/active-profile")>()),
    activeProfileId: () => mockProfile,
}));

vi.mock("@/lib/convex", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/convex")>()),
    cloudQuery: () => Effect.succeed([]),
}));
vi.mock("@/lib/joined-profiles", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/joined-profiles")>()),
    isSharedLedger: () => false,
}));

import { completeAdoptionCommand, reconcileAdoption } from "./lifecycle-commands";

const ACCOUNT = "account-a";

function engineReading(remote: "empty" | "populated") {
    const replaced = vi.fn();
    const engine: AdoptionEngine = {
        accountLedger: () => Effect.succeed(remote),
        discardAccountLedger: () => Effect.void,
        replaceFromAccount: () => Effect.sync(replaced),
    };
    return { engine, replaced };
}

const NOW = Date.UTC(2026, 2, 4);

const accountRow = (seq: number): PulledRow => ({
    deletedAt: null,
    deviceId: "peer",
    fields: {
        amount: seq,
        amountUsd: null,
        categoryId: null,
        currency: null,
        customColor: null,
        date: NOW,
        day: NOW,
        details: null,
        emoji: null,
        exchangeRate: null,
        exchangeRateType: null,
        icon: null,
        imageColor: null,
        imageUri: null,
        income: false,
        month: NOW,
        note: `account ${seq}`,
        onceRecurring: false,
        recurringCoefficient: 1,
        recurringEndDate: null,
        recurringType: 0,
    },
    localId: `account-${seq}`,
    restoredAt: null,
    seq,
    table: "transactions",
    updatedAt: NOW,
});

/** The real engine over an account of 40 entries. `arriving` runs before each answer, with how many came before it. */
function accountEngine(db: Database, arriving: (answered: number) => Promise<unknown> = async () => undefined) {
    const rows = Array.from({ length: 40 }, (_, index) => accountRow(index + 1));
    const pushed = vi.fn();
    let answered = 0;
    const pull: PullFn = ({ cursor }) =>
        Effect.promise(async () => {
            const before = answered;
            answered += 1;
            await arriving(before);
            return { cursor: rows.length, hasMore: false, rows: rows.filter((row) => row.seq > cursor) };
        });
    const push = () =>
        Effect.sync(() => {
            pushed();
            return { accepted: 0, nextSeq: 41, skipped: 0 };
        });
    const engine: AdoptionEngine = {
        accountLedger: () => accountLedgerState(pull),
        discardAccountLedger: () => discardAccountLedger(db, { pull, push }),
        replaceFromAccount: (accountId, replaceable) => replaceLocalFromAccount(db, pull, accountId, replaceable),
    };
    return { engine, pushed };
}

const addEntry = (db: Database, id: string) => {
    const now = new Date(NOW);
    return db
        .insert(transactions)
        .values({ amount: 5, date: now, day: now, id, income: false, month: now, updatedAt: now });
};

async function reconcile(db: Database) {
    return Effect.runPromise(reconcileAdoption({ accountId: ACCOUNT, db }));
}

async function chooseKeepLocal(db: Database) {
    const registry = AtomRegistry.make({ initialValues: [[appRuntime.layer, Layer.empty]] });
    const result = await completeAdoptionCommand.run(registry, {
        accountId: ACCOUNT,
        actions: choiceActions("keep-local"),
        db,
    });
    registry.dispose();
    return AsyncResult.isSuccess(result);
}

describe("reconcileAdoption", () => {
    let db: Database;

    beforeEach(async () => {
        db = migratedDatabase();
        mockRegistry = db;
        await Effect.runPromise(seedCategories(db, "en"));
        mockEngine = null;
        mockProfile = undefined;
    });

    it("defers without touching either ledger when no engine can read the account", async () => {
        await expect(reconcile(db)).resolves.toBe("defer");

        await expect(Effect.runPromise(adoptedAccount(db))).resolves.toBeNull();
        await expect(Effect.runPromise(isSyncEnabled(db))).resolves.toBe(false);
    });

    it("asks instead of acting when both ledgers hold data", async () => {
        const now = new Date();
        await db.insert(transactions).values({
            amount: 5,
            date: now,
            day: now,
            id: "t1",
            income: false,
            month: now,
            updatedAt: now,
        });
        const { engine, replaced } = engineReading("populated");
        mockEngine = engine;

        await expect(reconcile(db)).resolves.toBe("ask");

        expect(replaced).not.toHaveBeenCalled();
        await expect(Effect.runPromise(adoptedAccount(db))).resolves.toBeNull();
        await expect(Effect.runPromise(isSyncEnabled(db))).resolves.toBe(false);
    });

    it("replaces an empty local ledger from the account, then marks the account adopted", async () => {
        const { engine, replaced } = engineReading("populated");
        mockEngine = engine;

        await expect(reconcile(db)).resolves.toBe("settled");

        expect(replaced).toHaveBeenCalledOnce();
        await expect(Effect.runPromise(adoptedAccount(db))).resolves.toBe(ACCOUNT);
        await expect(Effect.runPromise(isSyncEnabled(db))).resolves.toBe(true);
    });

    it("pushes a new profile's chosen currency from the phone that made it", async () => {
        mockProfile = "6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b";
        mockEngine = engineReading("empty").engine;
        await Effect.runPromise(Meta.set(db, "profileMadeHere", true));

        await expect(reconcile(db)).resolves.toBe("settled");

        await expect(db.select().from(outbox)).resolves.not.toHaveLength(0);
    });

    it("keeps another phone's bootstrap currency off a profile its maker has not pushed yet", async () => {
        mockProfile = "6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b";
        mockEngine = engineReading("empty").engine;

        await expect(reconcile(db)).resolves.toBe("settled");

        await expect(db.select().from(outbox)).resolves.toHaveLength(0);
    });

    it("never asks about rows another check is still bringing from the account", async () => {
        const phone = transactionalDatabase();
        await Effect.runPromise(seedCategories(phone, "en"));
        let second: Promise<string> | undefined;
        mockEngine = accountEngine(phone, async (answered) => {
            // The write is about to start, so the second check gets its own answer while it runs.
            if (answered === 1) {
                second = reconcile(phone);
            } else if (answered === 2) {
                await vi.waitUntil(async () => (await phone.select().from(transactions)).length > 0, { interval: 0 });
            }
        }).engine;

        await expect(reconcile(phone)).resolves.toBe("settled");
        await expect(second).resolves.toBe("settled");
        await expect(phone.select().from(transactions)).resolves.toHaveLength(40);
    });

    it("asks, and keeps the entry, when one is logged while the account is still coming down", async () => {
        const phone = transactionalDatabase();
        await Effect.runPromise(seedCategories(phone, "en"));
        mockEngine = accountEngine(phone, async (answered) => {
            if (answered === 1) {
                await addEntry(phone, "logged-meanwhile");
            }
        }).engine;

        await expect(reconcile(phone)).resolves.toBe("ask");
        const kept = await phone.select({ id: transactions.id }).from(transactions);
        expect(kept).toStrictEqual([{ id: "logged-meanwhile" }]);
        await expect(Effect.runPromise(adoptedAccount(phone))).resolves.toBeNull();
    });

    it("erases nothing on the account for a choice tapped after the ledger was settled", async () => {
        const phone = transactionalDatabase();
        await Effect.runPromise(seedCategories(phone, "en"));
        const { engine, pushed } = accountEngine(phone);
        mockEngine = engine;
        await reconcile(phone);
        await phone.delete(transactions);

        await expect(chooseKeepLocal(phone)).resolves.toBe(true);

        expect(pushed).not.toHaveBeenCalled();
    });

    it("erases the account's entries only for a choice between two ledgers", async () => {
        const phone = transactionalDatabase();
        await Effect.runPromise(seedCategories(phone, "en"));
        await addEntry(phone, "mine");
        const { engine, pushed } = accountEngine(phone);
        mockEngine = engine;

        await expect(reconcile(phone)).resolves.toBe("ask");
        expect(pushed).not.toHaveBeenCalled();
        await expect(chooseKeepLocal(phone)).resolves.toBe(true);

        expect(pushed).toHaveBeenCalledOnce();
        await expect(Effect.runPromise(adoptedAccount(phone))).resolves.toBe(ACCOUNT);
    });
});
