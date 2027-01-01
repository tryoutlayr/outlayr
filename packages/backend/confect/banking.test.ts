/// <reference types="vite/client" />

import mcpTest from "@convex-dev/mcp/test";
import workpoolTest from "@convex-dev/workpool/test";
import type {
    BankAccount,
    BankAccountRef,
    BankingClient,
    BankingProviderName,
    Institution,
} from "@outlayr/banking/provider";
import { BankingError } from "@outlayr/banking/provider";
import { bankingProviders } from "@outlayr/banking/registry";
import { PRO_ENTITLEMENT_ID } from "@outlayr/money/contract";
import { LEDGER_CELLS_VERSION } from "@outlayr/money/ledger-cells";
import { DAY_MS, fixedOffset, isoDay, zoneOffsets } from "@outlayr/money/ledger-zone";
import { RevenueCat } from "convex-revenuecat";
import type { RevenueCatSubscriber } from "convex-revenuecat";
import revenuecatTest from "convex-revenuecat/test";
import { convexTest } from "convex-test";
import type { WithoutSystemFields } from "convex/server";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { api, components, internal } from "../convex/_generated/api";
import type { Doc } from "../convex/_generated/dataModel";
import schema from "../convex/schema";
import { toBankEntry, forgetBankUser } from "./banking";
import { nextBalance, openingFromBank } from "./banking.impl";
import { PURGE_BATCH } from "./lib/account";
import { sealGrant } from "./lib/bankGrant";
import { outboundHttp } from "./lib/http";
import { runEdge } from "./lib/runEdge";
import { incomingWins } from "./lib/syncTables";
import { keyedLocalId } from "./mcpEntries";
import {
    accountDeletionJob,
    authenticatedAs,
    grantPro,
    modules,
    revokePro,
    seedAuthUser,
    seedProUser,
} from "./test.helpers";

type TestClient = ReturnType<typeof setup>;
type Row<Table extends "accounts" | "categories"> = WithoutSystemFields<Doc<Table>>;
type Tx = Parameters<typeof toBankEntry>[1];

const at = (iso: string) => Date.parse(iso);
const NOW = at("2027-01-05T15:00:00Z");

let seq = 0;
const envelope = (localId: string, userId: string) => {
    seq += 1;
    return { deletedAt: null, deviceId: "phone", localId, seq, updatedAt: 1, userId };
};

const categoryRow = (userId: string, localId: string, name: string, income = false): Row<"categories"> => ({
    ...envelope(localId, userId),
    color: null,
    dateCreated: null,
    emoji: null,
    icon: null,
    income,
    name,
    parentId: null,
    sortOrder: 0,
});

const accountRow = (userId: string, localId: string, fields: Partial<Row<"accounts">> = {}): Row<"accounts"> => ({
    ...envelope(localId, userId),
    currency: "USD",
    customColor: null,
    dateCreated: 0,
    emoji: null,
    icon: null,
    imageColor: null,
    imageKey: null,
    initialBalance: 0,
    initialBalanceDate: 0,
    initialBalanceUsd: 0,
    kind: "asset",
    name: localId,
    sortOrder: 0,
    ...fields,
});

function setup() {
    const t = convexTest(schema, modules);
    mcpTest.register(t);
    revenuecatTest.register(t);
    return t;
}

interface LedgerSeed {
    accounts?: Row<"accounts">[];
    categories?: Row<"categories">[];
    sync?: boolean;
}

const seedLedger = (t: TestClient, userId: string, seed: LedgerSeed = {}) =>
    t.run(async (ctx) => {
        for (const row of seed.categories ?? [
            categoryRow(userId, "groceries", "Groceries"),
            categoryRow(userId, "salary", "Salary", true),
        ]) {
            await ctx.db.insert("categories", row);
        }
        for (const row of seed.accounts ?? [accountRow(userId, "checking")]) {
            await ctx.db.insert("accounts", row);
        }
        if (seed.sync !== false) {
            await ctx.db.insert("syncState", {
                cells: { building: false, run: 0, version: LEDGER_CELLS_VERSION },
                nextSeq: 1000,
                userId,
            });
        }
    });

const insertBank = (t: TestClient, userId: string, overrides: Partial<WithoutSystemFields<Doc<"bankAccounts">>> = {}) =>
    t.run((ctx) =>
        ctx.db.insert("bankAccounts", {
            accountId: "acct_1",
            filesInto: "checking",
            institution: "Chase",
            kind: "credit",
            last4: "9999",
            linkedAt: 1,
            name: "Sapphire",
            provider: "stripe",
            status: "active",
            userId,
            ...overrides,
        })
    );

const claimLease = async (t: TestClient, id: Awaited<ReturnType<typeof insertBank>>) => {
    const lease = await t.mutation(internal.banking.claimPull, { id });
    if (lease === null) {
        throw new Error("expected claimPull to hand out a lease");
    }
    return lease;
};

const institutionRow = (
    overrides: Partial<WithoutSystemFields<Doc<"bankInstitutions">>> = {}
): WithoutSystemFields<Doc<"bankInstitutions">> => ({
    catchAll: false,
    country: "US",
    externalId: "ins_1",
    logo: null,
    name: "Chase",
    popularity: 0,
    provider: "stripe",
    retired: false,
    seenAt: 1,
    ...overrides,
});

const bank = (overrides: Partial<Tx> = {}): Tx => ({
    accountId: "acct_1",
    amountMinor: -1234,
    currency: "USD",
    description: "Coffee",
    id: "tx_1",
    status: "posted" as const,
    transactedAt: at("2027-01-03T15:00:00Z"),
    ...overrides,
});

const linkedAccount = (overrides: Partial<BankAccount> = {}): BankAccount => ({
    balance: null,
    balances: false,
    id: "acct_1",
    connection: "acct_1",
    institution: "Chase",
    kind: "credit",
    last4: "9999",
    name: "Sapphire",
    status: "active",
    ...overrides,
});

// What a backup archive pushes back for one row: every field it stored, under the entry's own id.
const phoneFields = (row: Doc<"transactions">, transferId: string | null) => ({
    accountId: row.accountId ?? null,
    amount: row.amount,
    amountUsd: row.amountUsd,
    categoryId: row.categoryId,
    currency: row.currency,
    customColor: row.customColor,
    date: row.date,
    day: row.day,
    details: row.details,
    emoji: row.emoji,
    exchangeRate: row.exchangeRate,
    exchangeRateType: row.exchangeRateType,
    feeForId: row.feeForId ?? null,
    icon: row.icon,
    imageColor: row.imageColor,
    imageKey: row.imageKey,
    income: row.income,
    month: row.month,
    note: row.note,
    onceRecurring: row.onceRecurring,
    recurringCoefficient: row.recurringCoefficient,
    recurringEndDate: row.recurringEndDate,
    recurringType: row.recurringType,
    transferId,
    unreviewed: row.unreviewed ?? false,
});

const file = (t: TestClient, id: Awaited<ReturnType<typeof insertBank>>, lease: string, txs: Tx[]) =>
    t.mutation(internal.banking.fileTransactions, { id, lease, txs });

const localIdOf = async (userId: string, key: string) => Effect.runPromise(keyedLocalId(userId, key));

const sealedGrant = (t: TestClient, grant: string) => t.run((ctx) => Effect.runPromise(sealGrant(ctx, grant)));

const deleteAuthUser = (t: TestClient, userId: string) =>
    t.run(async (ctx) => {
        // SAFETY: the component types its references against its own generated api.
        await ctx.runMutation(
            components.betterAuth.adapter.deleteOne as never,
            {
                input: { model: "user", where: [{ field: "_id", operator: "eq", value: userId }] },
            } as never
        );
    });

const storedEntry = (t: TestClient, userId: string, localId: string) =>
    t.run((ctx) =>
        ctx.db
            .query("transactions")
            .withIndex("by_user_and_localId", (q) => q.eq("userId", userId).eq("localId", localId))
            .unique()
    );

type TxRow = WithoutSystemFields<Doc<"transactions">>;

const transactionRow = (userId: string, localId: string, fields: Partial<TxRow> = {}): TxRow => ({
    ...envelope(localId, userId),
    accountId: "checking",
    amount: 12.34,
    amountUsd: 12.34,
    categoryId: "groceries",
    currency: "USD",
    customColor: null,
    date: at("2027-01-03T15:00:00Z"),
    day: at("2027-01-03T00:00:00Z"),
    details: null,
    emoji: null,
    exchangeRate: 1,
    exchangeRateType: null,
    icon: null,
    imageColor: null,
    imageKey: null,
    income: false,
    month: at("2027-01-01T00:00:00Z"),
    note: "Coffee",
    onceRecurring: false,
    recurringCoefficient: 1,
    recurringEndDate: null,
    recurringType: 0,
    ...fields,
});

const insertEntry = (t: TestClient, row: TxRow) => t.run((ctx) => ctx.db.insert("transactions", row));

const bankRecord = (t: TestClient, userId: string, key: string) =>
    t.run((ctx) =>
        ctx.db
            .query("bankEntries")
            .withIndex("by_userId", (q) => q.eq("userId", userId).eq("key", key))
            .unique()
    );

const nextSeqOf = (t: TestClient, userId: string) =>
    t.run((ctx) =>
        ctx.db
            .query("syncState")
            .withIndex("by_user", (q) => q.eq("userId", userId))
            .unique()
    );

const syncEntitlement = async (t: TestClient, userId: string, expiresDate: string | null) => {
    await t.run((ctx) =>
        new RevenueCat(components.revenuecat).syncSubscriber(ctx, {
            appUserId: userId,
            subscriber: {
                entitlements: {
                    [PRO_ENTITLEMENT_ID]: {
                        expires_date: expiresDate,
                        product_identifier: "com.tryoutlayr.app.pro.monthly",
                        purchase_date: new Date().toISOString(),
                    },
                },
            },
        })
    );
};

const configureStripe = () => {
    vi.stubEnv("STRIPE_BANKING_WEBHOOK_SECRET", "whsec_banking_test");
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_banking");
};

const configurePlaid = () => {
    vi.stubEnv("CONVEX_SITE_URL", "https://example.convex.site");
    vi.stubEnv("PLAID_CLIENT_ID", "plaid-client-id");
    vi.stubEnv("PLAID_ENV", "sandbox");
    vi.stubEnv("PLAID_SECRET", "plaid-secret");
};

const overrideProvider = (name: BankingProviderName, overrides: Partial<BankingClient>) => {
    const original = bankingProviders[name];
    bankingProviders[name] = {
        connect: original.connect.pipe(
            Config.map((client) =>
                client.pipe(
                    Option.map((value) => ({
                        ...value,
                        ...overrides,
                    }))
                )
            )
        ),
    };
    return () => {
        bankingProviders[name] = original;
    };
};

const stripeFetch = () =>
    vi.fn(async (input: RequestInfo | URL) => {
        let url: string;
        if (typeof input === "string") {
            url = input;
        } else if (input instanceof URL) {
            url = input.toString();
        } else {
            ({ url } = input);
        }
        if (url.includes("/financial_connections/transactions")) {
            return Response.json({
                data: [
                    {
                        account: "acct_1",
                        amount: -1234,
                        currency: "USD",
                        description: "Coffee",
                        id: "tx_1",
                        status: "posted",
                        status_transitions: { posted_at: null },
                        transacted_at: at("2027-01-04T15:00:00Z") / 1000,
                    },
                ],
                has_more: false,
            });
        }
        return Response.json({
            balance: { as_of: at("2027-01-04T15:00:00Z") / 1000, current: { usd: -45_000 } },
            category: "cash",
            display_name: "Checking",
            id: "acct_1",
            institution_name: "Bank",
            last4: "4242",
            permissions: ["transactions", "balances"],
            status: "active",
            subscriptions: ["transactions"],
            transaction_refresh: {
                id: "refresh_1",
                last_attempted_at: at("2027-01-04T15:00:00Z") / 1000,
                status: "succeeded",
            },
        });
    });

afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

describe("bank transaction to entry", () => {
    const utc = fixedOffset(0);

    it("turns cents into the currency's major unit and counts a debit as an expense", () => {
        expect(toBankEntry("stripe", bank(), utc)).toMatchObject({
            amount: 12.34,
            currency: "USD",
            income: false,
        });
    });

    it("uses the currency's own decimals", () => {
        expect(toBankEntry("stripe", bank({ amountMinor: -500, currency: "JPY" }), utc)).toMatchObject({
            amount: 500,
            currency: "JPY",
        });
        expect(toBankEntry("stripe", bank({ amountMinor: -1234, currency: "KWD" }), utc)).toMatchObject({
            amount: 1.234,
            currency: "KWD",
        });
    });

    it("drops a transaction with nothing to file", () => {
        expect(toBankEntry("stripe", bank({ amountMinor: 0, status: "posted" }), utc)).toBeNull();
    });

    it("keeps a zero-amount void so the entry can be removed", () => {
        expect(toBankEntry("stripe", bank({ amountMinor: 0, status: "void" }), utc)).toMatchObject({
            amount: 0,
            status: "void",
        });
    });

    it("files a date-only transaction at noon in the ledger's zone", () => {
        const dateOnly = bank({
            transactedAt: Date.UTC(2026, 11, 14, 12),
            transactedDay: "2026-12-14",
        });
        for (const zone of ["Pacific/Tongatapu", "America/Caracas"]) {
            const offsetAt = zoneOffsets(zone);
            if (offsetAt === null) {
                throw new Error(`expected a known zone: ${zone}`);
            }
            const entry = toBankEntry("plaid", dateOnly, offsetAt);
            if (entry === null) {
                throw new Error("expected an entry");
            }
            expect(isoDay(entry.date, offsetAt(entry.date))).toBe("2026-12-14");
        }
    });
});

describe("bank filing", () => {
    beforeEach(() => {
        vi.useFakeTimers({ now: NOW });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("files a first pull into the Personal ledger and moves the cursor past it", async () => {
        configureStripe();
        const t = setup();
        const owner = await seedProUser(t);
        await seedLedger(t, owner.userId);
        const id = await t.run((ctx) =>
            ctx.db.insert("bankAccounts", {
                accountId: "acct_1",
                institution: "Bank",
                kind: "cash",
                last4: "4242",
                linkedAt: 1,
                name: "Checking",
                provider: "stripe",
                filesInto: "checking",
                status: "active",
                userId: owner.userId,
            })
        );
        vi.stubGlobal("fetch", stripeFetch());

        await expect(t.action(internal.banking.pull, { id })).resolves.toBeNull();

        const row = await t.run((ctx) => ctx.db.get(id));
        expect(row).toMatchObject({
            cursor: "refresh_1",
            filedSeq: 1000,
            transactionsAsOf: at("2027-01-04T15:00:00Z"),
        });
        expect(row?.pulledAt).toBeGreaterThanOrEqual(NOW);
        const entries = await t.run((ctx) =>
            ctx.db
                .query("transactions")
                .withIndex("by_user_and_seq", (q) => q.eq("userId", owner.userId))
                .collect()
        );
        expect(entries).toHaveLength(1);
        expect(entries[0]).toMatchObject({
            accountId: "checking",
            amount: 12.34,
            amountUsd: 12.34,
            categoryId: "groceries",
            createdBy: null,
            currency: "USD",
            date: at("2027-01-04T15:00:00Z"),
            day: at("2027-01-04T00:00:00Z"),
            deviceId: "bank",
            income: false,
            month: at("2027-01-01T00:00:00Z"),
            note: "Coffee",
            seq: 1000,
        });
        expect(entries[0]?.updatedAt).toBeGreaterThanOrEqual(NOW);
        await expect(t.run((ctx) => ctx.db.query("inboundWrites").collect())).resolves.toHaveLength(0);
        expect((await nextSeqOf(t, owner.userId))?.nextSeq).toBe(1001);
        const scheduled = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
        expect(scheduled.filter(({ name }) => name === "ledgerCells:refresh")).toHaveLength(1);
    });

    it("writes nothing when a page is replayed", async () => {
        const t = setup();
        await seedLedger(t, "user-1");
        const id = await insertBank(t, "user-1");
        const lease = await claimLease(t, id);
        await expect(file(t, id, lease, [bank()])).resolves.toBeTruthy();
        const first = await storedEntry(t, "user-1", await localIdOf("user-1", "bank:stripe:tx_1"));
        const before = (await nextSeqOf(t, "user-1"))?.nextSeq;

        await expect(file(t, id, lease, [bank()])).resolves.toBeTruthy();

        expect((await nextSeqOf(t, "user-1"))?.nextSeq).toBe(before);
        await expect(storedEntry(t, "user-1", first?.localId ?? "")).resolves.toMatchObject({
            updatedAt: first?.updatedAt,
        });
        await expect(t.run((ctx) => ctx.db.query("bankEntries").collect())).resolves.toHaveLength(1);
    });

    it("records the highest seq a pull filed so a device can wait for its rows", async () => {
        const t = setup();
        await seedLedger(t, "user-1");
        const id = await insertBank(t, "user-1");
        const lease = await claimLease(t, id);

        await file(t, id, lease, [bank({ id: "tx_a" }), bank({ amountMinor: -500, id: "tx_b" })]);

        await expect(t.run((ctx) => ctx.db.get(id))).resolves.toMatchObject({ filedSeq: 1001 });
    });

    it("flags a fresh entry for review, leaves history alone, and keeps the flag through a bank patch", async () => {
        const t = setup();
        await seedLedger(t, "user-1");
        const id = await insertBank(t, "user-1");
        const lease = await claimLease(t, id);

        await file(t, id, lease, [
            bank({ amountMinor: -1234, id: "tx_recent", transactedAt: at("2027-01-03T15:00:00Z") }),
            bank({ amountMinor: -2000, id: "tx_old", transactedAt: at("2026-12-20T15:00:00Z") }),
        ]);
        const recentId = await localIdOf("user-1", "bank:stripe:tx_recent");
        const oldId = await localIdOf("user-1", "bank:stripe:tx_old");
        await expect(storedEntry(t, "user-1", recentId)).resolves.toMatchObject({ unreviewed: true });
        await expect(storedEntry(t, "user-1", oldId)).resolves.toMatchObject({ unreviewed: false });

        await file(t, id, lease, [
            bank({ amountMinor: -1300, id: "tx_recent", transactedAt: at("2027-01-04T15:00:00Z") }),
        ]);

        await expect(storedEntry(t, "user-1", recentId)).resolves.toMatchObject({ amount: 13, unreviewed: true });
        await expect(storedEntry(t, "user-1", oldId)).resolves.toMatchObject({ unreviewed: false });
    });

    it("moves a posted update over the fields the user has not edited and stamps the row past itself", async () => {
        const t = setup();
        await seedLedger(t, "user-1", {
            categories: [categoryRow("user-1", "groceries", "Groceries"), categoryRow("user-1", "dining", "Dining")],
        });
        await t.run((ctx) =>
            ctx.db.insert("transactions", {
                ...envelope("seen-before", "user-1"),
                accountId: null,
                amount: 9,
                amountUsd: 9,
                categoryId: "dining",
                currency: "USD",
                customColor: null,
                date: at("2027-01-01T00:00:00Z"),
                day: at("2027-01-01T00:00:00Z"),
                details: null,
                emoji: null,
                exchangeRate: 1,
                exchangeRateType: null,
                icon: null,
                imageColor: null,
                imageKey: null,
                income: false,
                month: at("2027-01-01T00:00:00Z"),
                note: "Coffee",
                onceRecurring: false,
                recurringCoefficient: 1,
                recurringEndDate: null,
                recurringType: 0,
            } satisfies WithoutSystemFields<Doc<"transactions">>)
        );
        const id = await insertBank(t, "user-1");
        const lease = await claimLease(t, id);
        await file(t, id, lease, [
            bank({ amountMinor: -1000, status: "pending", transactedAt: at("2027-01-03T15:00:00Z") }),
        ]);
        const localId = await localIdOf("user-1", "bank:stripe:tx_1");
        const first = await storedEntry(t, "user-1", localId);
        await t.run((ctx) => ctx.db.patch(first?._id ?? fail("expected the first entry"), { updatedAt: 500 }));

        await file(t, id, lease, [bank({ amountMinor: -1200, transactedAt: at("2027-01-04T15:00:00Z") })]);

        await expect(storedEntry(t, "user-1", localId)).resolves.toMatchObject({
            accountId: "checking",
            amount: 12,
            amountUsd: 12,
            categoryId: "dining",
            date: at("2027-01-04T15:00:00Z"),
            day: at("2027-01-04T00:00:00Z"),
            month: at("2027-01-01T00:00:00Z"),
            seq: 1001,
            updatedAt: 502,
        });
        expect((await nextSeqOf(t, "user-1"))?.nextSeq).toBe(1002);
    });

    it("leaves a field the user edited alone while the rest follows the bank", async () => {
        const t = setup();
        await seedLedger(t, "user-1");
        const id = await insertBank(t, "user-1");
        const lease = await claimLease(t, id);
        await file(t, id, lease, [bank({ amountMinor: -1234 })]);
        const localId = await localIdOf("user-1", "bank:stripe:tx_1");
        const first = await storedEntry(t, "user-1", localId);
        await t.run((ctx) =>
            ctx.db.patch(first?._id ?? fail("expected the first entry"), { amount: 10, updatedAt: 600 })
        );

        await file(t, id, lease, [bank({ amountMinor: -2000, transactedAt: at("2027-01-04T15:00:00Z") })]);

        await expect(storedEntry(t, "user-1", localId)).resolves.toMatchObject({
            amount: 10,
            amountUsd: 10,
            date: at("2027-01-04T15:00:00Z"),
            updatedAt: 602,
        });
    });

    it("keeps an amount the user set when the bank later reports the same amount, then more", async () => {
        const t = setup();
        await seedLedger(t, "user-1");
        const id = await insertBank(t, "user-1");
        const lease = await claimLease(t, id);
        await file(t, id, lease, [bank({ amountMinor: -1000 })]);
        const localId = await localIdOf("user-1", "bank:stripe:tx_1");
        const first = await storedEntry(t, "user-1", localId);
        await t.run((ctx) =>
            ctx.db.patch(first?._id ?? fail("expected the first entry"), {
                amount: 12,
                amountUsd: 12,
                updatedAt: 600,
            })
        );

        await file(t, id, lease, [bank({ amountMinor: -1200 })]);
        await expect(storedEntry(t, "user-1", localId)).resolves.toMatchObject({ amount: 12, amountUsd: 12 });

        await file(t, id, lease, [bank({ amountMinor: -1400 })]);
        await expect(storedEntry(t, "user-1", localId)).resolves.toMatchObject({ amount: 12, amountUsd: 12 });
    });

    it("applies a bank note correction after the row took the trimmed note", async () => {
        const t = setup();
        await seedLedger(t, "user-1");
        const id = await insertBank(t, "user-1");
        const lease = await claimLease(t, id);
        await file(t, id, lease, [bank({ description: "  Coffee  " })]);
        const localId = await localIdOf("user-1", "bank:stripe:tx_1");
        await expect(storedEntry(t, "user-1", localId)).resolves.toMatchObject({ note: "Coffee" });

        await file(t, id, lease, [bank({ description: "Coffee Shop" })]);

        await expect(storedEntry(t, "user-1", localId)).resolves.toMatchObject({ note: "Coffee Shop" });
        await expect(bankRecord(t, "user-1", "bank:stripe:tx_1")).resolves.toMatchObject({
            note: "Coffee Shop",
            written: { note: "Coffee Shop" },
        });
    });

    it("keeps a custom rate the user set when the bank changes something else", async () => {
        const t = setup();
        await seedLedger(t, "user-1");
        const id = await insertBank(t, "user-1");
        const lease = await claimLease(t, id);
        await file(t, id, lease, [bank({ amountMinor: -1000, currency: "EUR" })]);
        const localId = await localIdOf("user-1", "bank:stripe:tx_1");
        const first = await storedEntry(t, "user-1", localId);
        await t.run((ctx) =>
            ctx.db.patch(first?._id ?? fail("expected the first entry"), {
                amountUsd: 100,
                exchangeRate: 10,
                exchangeRateType: "custom",
                updatedAt: 400,
            })
        );

        await file(t, id, lease, [bank({ amountMinor: -1000, currency: "EUR", description: "Coffee Shop" })]);

        await expect(storedEntry(t, "user-1", localId)).resolves.toMatchObject({
            amountUsd: 100,
            exchangeRate: 10,
            exchangeRateType: "custom",
            note: "Coffee Shop",
            updatedAt: 402,
        });
    });

    it("never brings back an entry the user deleted", async () => {
        const t = setup();
        await seedLedger(t, "user-1");
        const id = await insertBank(t, "user-1");
        const lease = await claimLease(t, id);
        await file(t, id, lease, [bank()]);
        const localId = await localIdOf("user-1", "bank:stripe:tx_1");
        const first = await storedEntry(t, "user-1", localId);
        await t.run((ctx) =>
            ctx.db.patch(first?._id ?? fail("expected the first entry"), { deletedAt: 100, updatedAt: 100 })
        );

        await file(t, id, lease, [bank({ amountMinor: -2000 })]);
        await file(t, id, lease, [bank({ amountMinor: 0, status: "void" })]);

        await expect(storedEntry(t, "user-1", localId)).resolves.toMatchObject({ amount: 12.34, deletedAt: 100 });
    });

    it("deletes a live entry on void and inserts nothing for an unknown void", async () => {
        const t = setup();
        await seedLedger(t, "user-1");
        const id = await insertBank(t, "user-1");
        const lease = await claimLease(t, id);
        await file(t, id, lease, [bank()]);

        await file(t, id, lease, [bank({ amountMinor: 0, status: "void" })]);
        await file(t, id, lease, [bank({ amountMinor: 0, id: "tx_unknown", status: "void" })]);

        const entries = await t.run((ctx) => ctx.db.query("transactions").collect());
        expect(entries).toHaveLength(1);
        expect(entries[0]?.deletedAt).toBeGreaterThanOrEqual(NOW);
        expect(entries[0]?.seq).toBe(1001);
        await expect(t.run((ctx) => ctx.db.query("bankEntries").collect())).resolves.toHaveLength(1);
    });

    it("files an income entry under the category it creates when the ledger has none", async () => {
        const t = setup();
        await seedLedger(t, "user-1", { categories: [categoryRow("user-1", "groceries", "Groceries")] });
        const id = await insertBank(t, "user-1");
        const lease = await claimLease(t, id);

        await expect(file(t, id, lease, [bank({ amountMinor: 5000 })])).resolves.toBeTruthy();

        const categoryLocalId = await localIdOf("user-1", "bank-category:income");
        const category = await t.run((ctx) =>
            ctx.db
                .query("categories")
                .withIndex("by_user_and_localId", (q) => q.eq("userId", "user-1").eq("localId", categoryLocalId))
                .unique()
        );
        expect(category).toMatchObject({
            deviceId: "bank",
            income: true,
            name: "Income",
            parentId: null,
            seq: 1000,
        });
        const entry = await storedEntry(t, "user-1", await localIdOf("user-1", "bank:stripe:tx_1"));
        expect(entry).toMatchObject({ amount: 50, categoryId: categoryLocalId, income: true, seq: 1001 });
        expect((await nextSeqOf(t, "user-1"))?.nextSeq).toBe(1002);
    });

    it("revives a deleted generated category ahead of the tombstone a phone still holds", async () => {
        const t = setup();
        await seedLedger(t, "user-1", { categories: [categoryRow("user-1", "salary", "Salary", true)] });
        const localId = await localIdOf("user-1", "bank-category:expense");
        await t.run((ctx) =>
            ctx.db.insert("categories", {
                ...categoryRow("user-1", localId, "Expenses"),
                deletedAt: 100,
                updatedAt: 100,
            })
        );
        const id = await insertBank(t, "user-1");
        const lease = await claimLease(t, id);

        await file(t, id, lease, [bank()]);

        const revived = await t.run((ctx) =>
            ctx.db
                .query("categories")
                .withIndex("by_user_and_localId", (q) => q.eq("userId", "user-1").eq("localId", localId))
                .unique()
        );
        expect(revived).toMatchObject({ deletedAt: null, deviceId: "bank" });
        expect(revived?.restoredAt ?? 0).toBeGreaterThanOrEqual(NOW);
        expect(revived?.restoredAt ?? 0).toBeGreaterThan(100);
        expect(incomingWins({ deletedAt: 100, deviceId: "phone", updatedAt: 100 }, revived)).toBeFalsy();
    });

    it("refuses to file into a ledger with no categories yet, so the cursor stays", async () => {
        const t = setup();
        await seedLedger(t, "user-1", { categories: [] });
        const id = await insertBank(t, "user-1");
        const lease = await claimLease(t, id);

        await expect(file(t, id, lease, [bank()])).resolves.toBeFalsy();

        await expect(t.run((ctx) => ctx.db.query("transactions").collect())).resolves.toHaveLength(0);
        await expect(t.run((ctx) => ctx.db.query("bankEntries").collect())).resolves.toHaveLength(0);
        expect((await nextSeqOf(t, "user-1"))?.nextSeq).toBe(1000);
    });

    it("lets a phone edit pushed after a bank update win the whole row", async () => {
        const t = setup();
        const owner = await seedProUser(t);
        await seedLedger(t, owner.userId);
        const id = await insertBank(t, owner.userId);
        const lease = await claimLease(t, id);
        await file(t, id, lease, [bank()]);
        const localId = await localIdOf(owner.userId, "bank:stripe:tx_1");
        const first = await storedEntry(t, owner.userId, localId);
        if (!first) {
            throw new Error("expected the bank entry");
        }

        await authenticatedAs(t, owner).mutation(api.sync.push, {
            deviceId: "phone",
            rows: [
                {
                    deletedAt: null,
                    fields: {
                        ...phoneFields(first, null),
                        amount: 99,
                        amountUsd: 99,
                    },
                    localId,
                    table: "transactions",
                    updatedAt: first.updatedAt + 1,
                },
            ],
        });

        await expect(storedEntry(t, owner.userId, localId)).resolves.toMatchObject({ amount: 99, deviceId: "phone" });
    });

    it("keeps the posted amount when a phone confirms the pending row it never refreshed", async () => {
        const t = setup();
        const owner = await seedProUser(t);
        await seedLedger(t, owner.userId);
        const id = await insertBank(t, owner.userId);
        const lease = await claimLease(t, id);
        await file(t, id, lease, [bank({ amountMinor: -1000, status: "pending" })]);
        const localId = await localIdOf(owner.userId, "bank:stripe:tx_1");
        const first = await storedEntry(t, owner.userId, localId);
        if (!first) {
            throw new Error("expected the bank entry");
        }
        await file(t, id, lease, [bank({ amountMinor: -1200 })]);

        await authenticatedAs(t, owner).mutation(api.sync.push, {
            deviceId: "phone",
            rows: [
                {
                    deletedAt: null,
                    fields: { ...phoneFields(first, null), unreviewed: false },
                    localId,
                    table: "transactions",
                    updatedAt: first.updatedAt + 1,
                },
            ],
        });

        await expect(storedEntry(t, owner.userId, localId)).resolves.toMatchObject({ amount: 12, deviceId: "bank" });
    });
});

describe("card payment suggestions", () => {
    beforeEach(() => {
        vi.useFakeTimers({ now: NOW });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    interface PaymentPair {
        card: Awaited<ReturnType<typeof insertBank>>;
        cardLease: string;
        checking: Awaited<ReturnType<typeof insertBank>>;
        checkingLease: string;
        owner: Awaited<ReturnType<typeof seedAuthUser>>;
        userId: string;
    }

    const seedPaymentPair = async (
        t: TestClient,
        options: {
            accounts?: (userId: string) => Row<"accounts">[];
            card?: Partial<WithoutSystemFields<Doc<"bankAccounts">>>;
            checking?: Partial<WithoutSystemFields<Doc<"bankAccounts">>>;
        } = {}
    ): Promise<PaymentPair> => {
        const owner = await seedAuthUser(t);
        const { userId } = owner;
        await seedLedger(t, userId, {
            accounts: options.accounts?.(userId) ?? [
                accountRow(userId, "checking"),
                accountRow(userId, "card", { kind: "liability", name: "Sapphire" }),
            ],
        });
        const checking = await insertBank(t, userId, {
            accountId: "acct_checking",
            filesInto: "checking",
            kind: "cash",
            last4: "4242",
            name: "Checking",
            ...options.checking,
        });
        const card = await insertBank(t, userId, {
            accountId: "acct_card",
            filesInto: "card",
            kind: "credit",
            last4: "9999",
            name: "Sapphire",
            ...options.card,
        });
        return {
            card,
            cardLease: await claimLease(t, card),
            checking,
            checkingLease: await claimLease(t, checking),
            owner,
            userId,
        };
    };

    const paymentOut = (overrides: Partial<Tx> = {}) =>
        bank({
            accountId: "acct_checking",
            amountMinor: -1234,
            description: "Payment to Sapphire",
            id: "tx_payment",
            transactedAt: at("2027-01-03T15:00:00Z"),
            ...overrides,
        });

    const paymentIn = (overrides: Partial<Tx> = {}) =>
        bank({
            accountId: "acct_card",
            amountMinor: 1234,
            description: "Payment received",
            id: "tx_credit",
            transactedAt: at("2027-01-05T15:00:00Z"),
            ...overrides,
        });

    const transfersOf = (t: TestClient) => t.run((ctx) => ctx.db.query("transfers").collect());

    const outflowId = (pair: PaymentPair) => localIdOf(pair.userId, "bank:stripe:tx_payment");

    const inflowId = (pair: PaymentPair) => localIdOf(pair.userId, "bank:stripe:tx_credit");

    const suggestionsFor = (t: TestClient, pair: PaymentPair, now = NOW) =>
        authenticatedAs(t, pair.owner).query(api.banking.cardPayments, { now });

    // Without a frozen copy the confirm reads the rows as they stand, which is what the sheet showed when it opened.
    const confirmPair = async (
        t: TestClient,
        pair: PaymentPair,
        shown?: { inflowAmount: number; inflowDate: number; outflowAmount: number; outflowDate: number }
    ) => {
        const inflow = await storedEntry(t, pair.userId, await inflowId(pair));
        const outflow = await storedEntry(t, pair.userId, await outflowId(pair));
        if (inflow === null || outflow === null) {
            throw new Error("expected both rows of the pair");
        }
        return authenticatedAs(t, pair.owner).mutation(api.banking.confirmCardPayment, {
            inflowAmount: shown?.inflowAmount ?? inflow.amount,
            inflowDate: shown?.inflowDate ?? inflow.date,
            inflowId: await inflowId(pair),
            outflowAmount: shown?.outflowAmount ?? outflow.amount,
            outflowDate: shown?.outflowDate ?? outflow.date,
            outflowId: await outflowId(pair),
        });
    };

    const dismissPair = async (t: TestClient, pair: PaymentPair) =>
        authenticatedAs(t, pair.owner).mutation(api.banking.dismissCardPayment, {
            inflowId: await inflowId(pair),
            outflowId: await outflowId(pair),
        });

    const storedRowOrFail = async (t: TestClient, pair: PaymentPair, localId: string) => {
        const row = await storedEntry(t, pair.userId, localId);
        if (row === null) {
            throw new Error(`expected a stored row for ${localId}`);
        }
        return row;
    };

    const restoreFromPhone = async (
        t: TestClient,
        pair: PaymentPair,
        localId: string,
        restoredAt: number,
        transferId: string | null = null
    ) => {
        const row = await storedRowOrFail(t, pair, localId);
        return authenticatedAs(t, pair.owner).mutation(api.sync.push, {
            deviceId: "phone",
            rows: [
                {
                    deletedAt: null,
                    fields: phoneFields(row, transferId),
                    localId,
                    restoredAt,
                    table: "transactions",
                    updatedAt: row.updatedAt + 1,
                },
            ],
        });
    };

    const deleteFromPhone = async (
        t: TestClient,
        pair: PaymentPair,
        localId: string,
        deletedAt: number,
        updatedAt: number
    ) => {
        const row = await storedRowOrFail(t, pair, localId);
        return authenticatedAs(t, pair.owner).mutation(api.sync.push, {
            deviceId: "phone",
            rows: [{ deletedAt, fields: phoneFields(row, null), localId, table: "transactions", updatedAt }],
        });
    };

    const convertPair = async (t: TestClient, pair: PaymentPair, amountMinor: number) => {
        await file(t, pair.checking, pair.checkingLease, [paymentOut({ amountMinor: -amountMinor })]);
        await file(t, pair.card, pair.cardLease, [paymentIn({ amountMinor })]);
        await expect(confirmPair(t, pair)).resolves.toStrictEqual({ kind: "done" });
    };

    it("suggests the checking payment and the card credit two days later", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await file(t, pair.checking, pair.checkingLease, [paymentOut()]);
        await file(t, pair.card, pair.cardLease, [paymentIn()]);

        await expect(suggestionsFor(t, pair)).resolves.toStrictEqual([
            {
                currency: "USD",
                inflow: {
                    accountId: "card",
                    amount: 12.34,
                    date: at("2027-01-05T15:00:00Z"),
                    localId: await inflowId(pair),
                },
                outflow: {
                    accountId: "checking",
                    amount: 12.34,
                    date: at("2027-01-03T15:00:00Z"),
                    localId: await outflowId(pair),
                },
            },
        ]);
    });

    it("leaves out a pair when neither ledger account is a liability", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t, {
            accounts: (userId) => [accountRow(userId, "checking"), accountRow(userId, "savings", { name: "Savings" })],
            card: { filesInto: "savings" },
        });
        await file(t, pair.checking, pair.checkingLease, [paymentOut()]);
        await file(t, pair.card, pair.cardLease, [paymentIn()]);

        await expect(suggestionsFor(t, pair)).resolves.toStrictEqual([]);
    });

    it("leaves out a pair when the amounts differ", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await file(t, pair.checking, pair.checkingLease, [paymentOut()]);
        await file(t, pair.card, pair.cardLease, [paymentIn({ amountMinor: 1300 })]);

        await expect(suggestionsFor(t, pair)).resolves.toStrictEqual([]);
    });

    it("leaves out a pair when the currencies differ", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await file(t, pair.checking, pair.checkingLease, [paymentOut()]);
        await file(t, pair.card, pair.cardLease, [paymentIn({ currency: "EUR" })]);

        await expect(suggestionsFor(t, pair)).resolves.toStrictEqual([]);
    });

    it("leaves out a pair when the dates are four days apart", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await file(t, pair.checking, pair.checkingLease, [paymentOut()]);
        await file(t, pair.card, pair.cardLease, [paymentIn({ transactedAt: at("2027-01-07T15:00:00Z") })]);

        await expect(suggestionsFor(t, pair)).resolves.toStrictEqual([]);
    });

    it("never suggests a pending entry", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await file(t, pair.checking, pair.checkingLease, [paymentOut()]);
        await file(t, pair.card, pair.cardLease, [paymentIn({ status: "pending" })]);

        await expect(suggestionsFor(t, pair)).resolves.toStrictEqual([]);
    });

    it("leaves out a pair when the user edited one of the rows", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await file(t, pair.checking, pair.checkingLease, [paymentOut()]);
        const first = await storedEntry(t, pair.userId, await outflowId(pair));
        await t.run((ctx) =>
            ctx.db.patch(first?._id ?? fail("expected the outflow"), { note: "Payment I made", updatedAt: NOW + 10 })
        );
        await file(t, pair.card, pair.cardLease, [paymentIn()]);

        await expect(suggestionsFor(t, pair)).resolves.toStrictEqual([]);
    });

    it("leaves out a pair when either side has two candidates", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await file(t, pair.checking, pair.checkingLease, [paymentOut()]);
        await file(t, pair.card, pair.cardLease, [
            paymentIn(),
            paymentIn({ id: "tx_credit_again", description: "Payment received again" }),
        ]);

        await expect(suggestionsFor(t, pair)).resolves.toStrictEqual([]);
    });

    it("leaves out an outflow that matches two inflows", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await file(t, pair.checking, pair.checkingLease, [
            paymentOut(),
            paymentOut({ id: "tx_payment_again", description: "Payment to Sapphire again" }),
        ]);
        await file(t, pair.card, pair.cardLease, [paymentIn()]);

        await expect(suggestionsFor(t, pair)).resolves.toStrictEqual([]);
    });

    it("leaves out a pair dated more than 45 days ago", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await file(t, pair.checking, pair.checkingLease, [paymentOut({ transactedAt: at("2026-11-15T15:00:00Z") })]);
        await file(t, pair.card, pair.cardLease, [paymentIn({ transactedAt: at("2026-11-16T15:00:00Z") })]);

        await expect(suggestionsFor(t, pair)).resolves.toStrictEqual([]);
    });

    it("leaves out a dismissed pair, even after another pull", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await file(t, pair.checking, pair.checkingLease, [paymentOut()]);
        await file(t, pair.card, pair.cardLease, [paymentIn()]);

        await expect(dismissPair(t, pair)).resolves.toBeTruthy();
        await expect(bankRecord(t, pair.userId, "bank:stripe:tx_payment")).resolves.toMatchObject({
            dismissedAt: expect.any(Number),
        });
        await expect(bankRecord(t, pair.userId, "bank:stripe:tx_credit")).resolves.toMatchObject({
            dismissedAt: expect.any(Number),
        });
        await expect(suggestionsFor(t, pair)).resolves.toStrictEqual([]);

        await file(t, pair.checking, pair.checkingLease, [paymentOut({ postedAt: NOW })]);
        await file(t, pair.card, pair.cardLease, [paymentIn({ postedAt: NOW })]);

        await expect(suggestionsFor(t, pair)).resolves.toStrictEqual([]);
    });

    it("leaves out a pair that already has a transfer", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await file(t, pair.checking, pair.checkingLease, [paymentOut()]);
        await file(t, pair.card, pair.cardLease, [paymentIn()]);
        const out = await bankRecord(t, pair.userId, "bank:stripe:tx_payment");
        const received = await bankRecord(t, pair.userId, "bank:stripe:tx_credit");
        await t.run(async (ctx) => {
            await ctx.db.patch(out?._id ?? fail("expected the outflow record"), { transferId: "transfer-1" });
            await ctx.db.patch(received?._id ?? fail("expected the inflow record"), { transferId: "transfer-1" });
        });

        await expect(suggestionsFor(t, pair)).resolves.toStrictEqual([]);
    });

    it("converts the pair into one transfer on confirm", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await file(t, pair.checking, pair.checkingLease, [paymentOut()]);
        await file(t, pair.card, pair.cardLease, [paymentIn()]);
        const outId = await outflowId(pair);
        const inId = await inflowId(pair);
        const before = await storedEntry(t, pair.userId, outId);

        await expect(confirmPair(t, pair)).resolves.toStrictEqual({ kind: "done" });

        const transfers = await transfersOf(t);
        expect(transfers).toHaveLength(1);
        const [transfer] = transfers;
        const out = await storedEntry(t, pair.userId, outId);
        const received = await storedEntry(t, pair.userId, inId);
        expect(transfer).toMatchObject({
            date: at("2027-01-03T15:00:00Z"),
            dateCreated: out?.deletedAt,
            day: at("2027-01-03T00:00:00Z"),
            deletedAt: null,
            deviceId: "bank",
            exchangeRate: 1,
            exchangeRateType: null,
            fromAccountId: "checking",
            fromAmount: 12.34,
            fromAmountUsd: 12.34,
            fromCurrency: "USD",
            month: at("2027-01-01T00:00:00Z"),
            note: "Payment to Sapphire",
            seq: 1004,
            toAccountId: "card",
            toAmount: 12.34,
            toAmountUsd: 12.34,
            toCurrency: "USD",
            updatedAt: out?.deletedAt,
            userId: pair.userId,
        });
        expect(out).toMatchObject({
            deletedAt: expect.any(Number),
            seq: 1002,
            transferId: transfer?.localId,
            updatedAt: (before?.updatedAt ?? 0) + 2,
        });
        expect(received).toMatchObject({
            deletedAt: out?.deletedAt,
            seq: 1003,
            transferId: transfer?.localId,
            updatedAt: (out?.deletedAt ?? 0) + 2,
        });
        await expect(bankRecord(t, pair.userId, "bank:stripe:tx_payment")).resolves.toMatchObject({
            transferId: transfer?.localId,
        });
        await expect(bankRecord(t, pair.userId, "bank:stripe:tx_credit")).resolves.toMatchObject({
            transferId: transfer?.localId,
        });
        await expect(t.run((ctx) => ctx.db.get(pair.checking))).resolves.toMatchObject({ filedSeq: 1004 });
        await expect(t.run((ctx) => ctx.db.get(pair.card))).resolves.toMatchObject({ filedSeq: 1004 });
        expect((await nextSeqOf(t, pair.userId))?.nextSeq).toBe(1005);
        await expect(suggestionsFor(t, pair)).resolves.toStrictEqual([]);
    });

    it("neither resurrects the rows nor suggests the pair again on a later pull", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await file(t, pair.checking, pair.checkingLease, [paymentOut()]);
        await file(t, pair.card, pair.cardLease, [paymentIn()]);
        await expect(confirmPair(t, pair)).resolves.toStrictEqual({ kind: "done" });
        const [transfer] = await transfersOf(t);
        const outId = await outflowId(pair);
        const inId = await inflowId(pair);

        await file(t, pair.checking, pair.checkingLease, [paymentOut({ postedAt: NOW })]);
        await file(t, pair.card, pair.cardLease, [paymentIn({ postedAt: NOW })]);

        await expect(transfersOf(t)).resolves.toHaveLength(1);
        await expect(storedEntry(t, pair.userId, outId)).resolves.toMatchObject({
            deletedAt: transfer?.dateCreated,
            seq: 1002,
        });
        await expect(storedEntry(t, pair.userId, inId)).resolves.toMatchObject({
            deletedAt: transfer?.dateCreated,
            seq: 1003,
        });
        await expect(bankRecord(t, pair.userId, "bank:stripe:tx_payment")).resolves.toMatchObject({
            transferId: transfer?.localId,
        });
        await expect(suggestionsFor(t, pair)).resolves.toStrictEqual([]);
    });

    it("rejects a pair whose row the user edited", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await file(t, pair.checking, pair.checkingLease, [paymentOut()]);
        await file(t, pair.card, pair.cardLease, [paymentIn()]);
        const first = await storedEntry(t, pair.userId, await outflowId(pair));
        await t.run((ctx) =>
            ctx.db.patch(first?._id ?? fail("expected the outflow"), { amount: 99, updatedAt: NOW + 10 })
        );

        await expect(confirmPair(t, pair)).resolves.toStrictEqual({ kind: "changed" });
        await expect(transfersOf(t)).resolves.toHaveLength(0);
    });

    it("refuses a confirm when the bank corrected a leg after the sheet opened", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await file(t, pair.checking, pair.checkingLease, [paymentOut({ amountMinor: -10_000 })]);
        await file(t, pair.card, pair.cardLease, [paymentIn({ amountMinor: 10_000 })]);
        const [shown] = await suggestionsFor(t, pair);
        if (shown === undefined) {
            throw new Error("expected the pair to be suggested");
        }
        await file(t, pair.checking, pair.checkingLease, [paymentOut({ amountMinor: -9000 })]);
        await file(t, pair.card, pair.cardLease, [paymentIn({ amountMinor: 9000 })]);

        await expect(
            confirmPair(t, pair, {
                inflowAmount: shown.inflow.amount,
                inflowDate: shown.inflow.date,
                outflowAmount: shown.outflow.amount,
                outflowDate: shown.outflow.date,
            })
        ).resolves.toStrictEqual({ kind: "changed" });
        await expect(transfersOf(t)).resolves.toHaveLength(0);
    });

    it("rejects a pair whose row the user deleted", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await file(t, pair.checking, pair.checkingLease, [paymentOut()]);
        await file(t, pair.card, pair.cardLease, [paymentIn()]);
        const first = await storedEntry(t, pair.userId, await inflowId(pair));
        await t.run((ctx) => ctx.db.patch(first?._id ?? fail("expected the inflow"), { deletedAt: 100 }));

        await expect(confirmPair(t, pair)).resolves.toStrictEqual({ kind: "changed" });
        await expect(transfersOf(t)).resolves.toHaveLength(0);
    });

    it("rejects a pair whose sides are reversed or the same entry", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await file(t, pair.checking, pair.checkingLease, [paymentOut()]);
        await file(t, pair.card, pair.cardLease, [paymentIn()]);
        const outId = await outflowId(pair);
        const inId = await inflowId(pair);
        const client = authenticatedAs(t, pair.owner);

        await expect(
            client.mutation(api.banking.confirmCardPayment, {
                inflowAmount: 0,
                inflowDate: 0,
                inflowId: outId,
                outflowAmount: 0,
                outflowDate: 0,
                outflowId: inId,
            })
        ).resolves.toStrictEqual({ kind: "changed" });
        await expect(
            client.mutation(api.banking.confirmCardPayment, {
                inflowAmount: 0,
                inflowDate: 0,
                inflowId: outId,
                outflowAmount: 0,
                outflowDate: 0,
                outflowId: outId,
            })
        ).resolves.toStrictEqual({ kind: "changed" });
        await expect(transfersOf(t)).resolves.toHaveLength(0);
    });

    it("rejects a linked bank record and a row moved to another account", async () => {
        const linked = setup();
        const linkedPair = await seedPaymentPair(linked);
        await file(linked, linkedPair.checking, linkedPair.checkingLease, [paymentOut()]);
        await file(linked, linkedPair.card, linkedPair.cardLease, [paymentIn()]);
        const record = await bankRecord(linked, linkedPair.userId, "bank:stripe:tx_credit");
        await linked.run((ctx) =>
            ctx.db.patch(record?._id ?? fail("expected the inflow record"), { origin: "linked" })
        );
        await expect(confirmPair(linked, linkedPair)).resolves.toStrictEqual({ kind: "changed" });
        await expect(transfersOf(linked)).resolves.toHaveLength(0);

        const moved = setup();
        const movedPair = await seedPaymentPair(moved);
        await file(moved, movedPair.checking, movedPair.checkingLease, [paymentOut()]);
        await file(moved, movedPair.card, movedPair.cardLease, [paymentIn()]);
        const row = await storedEntry(moved, movedPair.userId, await outflowId(movedPair));
        await moved.run((ctx) =>
            ctx.db.patch(row?._id ?? fail("expected the outflow row"), { accountId: "card", updatedAt: NOW + 10 })
        );
        await expect(confirmPair(moved, movedPair)).resolves.toStrictEqual({ kind: "changed" });
        await expect(transfersOf(moved)).resolves.toHaveLength(0);
    });

    it("rejects a pair that is already paired", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await file(t, pair.checking, pair.checkingLease, [paymentOut()]);
        await file(t, pair.card, pair.cardLease, [paymentIn()]);
        await expect(confirmPair(t, pair)).resolves.toStrictEqual({ kind: "done" });
        // Even if both rows came back exactly as filed, the records still name a transfer, so the pair is not offered
        // twice. Without that guard these two live rows and their written stamps would pair again.
        const out = await storedEntry(t, pair.userId, await outflowId(pair));
        const received = await storedEntry(t, pair.userId, await inflowId(pair));
        const outRecord = await bankRecord(t, pair.userId, "bank:stripe:tx_payment");
        const inRecord = await bankRecord(t, pair.userId, "bank:stripe:tx_credit");
        await t.run(async (ctx) => {
            await ctx.db.patch(out?._id ?? fail("expected the outflow"), {
                deletedAt: null,
                updatedAt: outRecord?.written.updatedAt ?? 0,
            });
            await ctx.db.patch(received?._id ?? fail("expected the inflow"), {
                deletedAt: null,
                updatedAt: inRecord?.written.updatedAt ?? 0,
            });
        });

        await expect(confirmPair(t, pair)).resolves.toStrictEqual({ kind: "changed" });
        await expect(transfersOf(t)).resolves.toHaveLength(1);
    });

    it("rejects a pending side, another amount, currency or span", async () => {
        const scenarios = [
            { name: "pending inflow", overrides: { status: "pending" as const } },
            { name: "another amount", overrides: { amountMinor: 1300 } },
            { name: "another currency", overrides: { currency: "EUR" } },
            { name: "four days apart", overrides: { transactedAt: at("2027-01-07T15:00:00Z") } },
        ];
        for (const scenario of scenarios) {
            const t = setup();
            const pair = await seedPaymentPair(t);
            await file(t, pair.checking, pair.checkingLease, [paymentOut()]);
            await file(t, pair.card, pair.cardLease, [paymentIn(scenario.overrides)]);

            await expect(confirmPair(t, pair)).resolves.toStrictEqual({ kind: "changed" });
            await expect(transfersOf(t)).resolves.toHaveLength(0);
        }
    });

    it("rejects a pair on one ledger account, without a liability or from an inactive bank", async () => {
        const sameAccount = setup();
        const same = await seedPaymentPair(sameAccount, { card: { filesInto: "checking" } });
        await file(sameAccount, same.checking, same.checkingLease, [paymentOut()]);
        await file(sameAccount, same.card, same.cardLease, [paymentIn()]);
        await expect(confirmPair(sameAccount, same)).resolves.toStrictEqual({ kind: "changed" });
        await expect(transfersOf(sameAccount)).resolves.toHaveLength(0);

        const noLiability = setup();
        const plain = await seedPaymentPair(noLiability, {
            accounts: (userId) => [accountRow(userId, "checking"), accountRow(userId, "savings", { name: "Savings" })],
            card: { filesInto: "savings" },
        });
        await file(noLiability, plain.checking, plain.checkingLease, [paymentOut()]);
        await file(noLiability, plain.card, plain.cardLease, [paymentIn()]);
        await expect(confirmPair(noLiability, plain)).resolves.toStrictEqual({ kind: "changed" });
        await expect(transfersOf(noLiability)).resolves.toHaveLength(0);

        const inactive = setup();
        const relink = await seedPaymentPair(inactive, { card: { status: "relink" } });
        await file(inactive, relink.checking, relink.checkingLease, [paymentOut()]);
        await file(inactive, relink.card, relink.cardLease, [paymentIn()]);
        await expect(confirmPair(inactive, relink)).resolves.toStrictEqual({ kind: "changed" });
        await expect(transfersOf(inactive)).resolves.toHaveLength(0);

        const untargeted = setup();
        const orphan = await seedPaymentPair(untargeted, { card: { filesInto: null } });
        await file(untargeted, orphan.checking, orphan.checkingLease, [paymentOut()]);
        await file(untargeted, orphan.card, orphan.cardLease, [paymentIn()]);
        await expect(confirmPair(untargeted, orphan)).resolves.toStrictEqual({ kind: "changed" });
        await expect(transfersOf(untargeted)).resolves.toHaveLength(0);
    });

    it("reports each transfer leg at the bank's own date", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t, {
            checking: { balance: { asOf: at("2027-01-04T15:00:00Z"), currency: "USD", currentMinor: -1000 } },
        });
        await file(t, pair.checking, pair.checkingLease, [paymentOut({ postedAt: at("2027-01-05T15:00:00Z") })]);
        await file(t, pair.card, pair.cardLease, [paymentIn()]);
        await expect(confirmPair(t, pair)).resolves.toStrictEqual({ kind: "done" });
        const [transfer] = await transfersOf(t);

        const overview = await authenticatedAs(t, pair.owner).query(api.banking.overview, {});
        const view = overview.accounts.find((account) => account.id === pair.checking);

        expect(view?.transferLegs).toStrictEqual([
            {
                convertedDate: at("2027-01-03T15:00:00Z"),
                date: at("2027-01-05T15:00:00Z"),
                transferId: transfer?.localId,
            },
        ]);
        expect(view?.transferLegsComplete).toBeTruthy();
    });

    it("refuses the comparison for a leg paired before the paired date was recorded", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t, {
            checking: { balance: { asOf: at("2027-01-04T15:00:00Z"), currency: "USD", currentMinor: -1000 } },
        });
        await file(t, pair.checking, pair.checkingLease, [paymentOut({ postedAt: at("2027-01-05T15:00:00Z") })]);
        await file(t, pair.card, pair.cardLease, [paymentIn()]);
        await expect(confirmPair(t, pair)).resolves.toStrictEqual({ kind: "done" });
        const record = await bankRecord(t, pair.userId, "bank:stripe:tx_payment");
        if (record === null) {
            throw new Error("expected the outflow record");
        }
        await t.run((ctx) => ctx.db.patch(record._id, { pairedDate: undefined }));

        const overview = await authenticatedAs(t, pair.owner).query(api.banking.overview, {});
        const view = overview.accounts.find((account) => account.id === pair.checking);

        expect(view?.transferLegs).toStrictEqual([]);
        expect(view?.transferLegsComplete).toBeFalsy();
    });

    it("reports a leg posted more than a week before the snapshot", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t, {
            checking: { balance: { asOf: at("2027-01-11T15:00:00Z"), currency: "USD", currentMinor: -1000 } },
        });
        await file(t, pair.checking, pair.checkingLease, [paymentOut()]);
        await file(t, pair.card, pair.cardLease, [paymentIn()]);
        await expect(confirmPair(t, pair)).resolves.toStrictEqual({ kind: "done" });
        const [transfer] = await transfersOf(t);

        const overview = await authenticatedAs(t, pair.owner).query(api.banking.overview, {});
        const view = overview.accounts.find((account) => account.id === pair.checking);

        // The leg posted eight days before `asOf`; the old lookback dropped it and a moved transfer then showed a gap.
        expect(view?.transferLegs).toStrictEqual([
            {
                convertedDate: at("2027-01-03T15:00:00Z"),
                date: at("2027-01-03T15:00:00Z"),
                transferId: transfer?.localId,
            },
        ]);
        expect(view?.transferLegsComplete).toBeTruthy();
    });

    it("does not pair a card debit with a checking credit", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await file(t, pair.card, pair.cardLease, [
            bank({ accountId: "acct_card", amountMinor: -1234, description: "Coffee", id: "tx_purchase" }),
        ]);
        await file(t, pair.checking, pair.checkingLease, [
            bank({ accountId: "acct_checking", amountMinor: 1234, description: "Deposit", id: "tx_deposit" }),
        ]);

        await expect(suggestionsFor(t, pair)).resolves.toStrictEqual([]);
        await expect(
            authenticatedAs(t, pair.owner).mutation(api.banking.confirmCardPayment, {
                inflowAmount: 0,
                inflowDate: 0,
                inflowId: await localIdOf(pair.userId, "bank:stripe:tx_deposit"),
                outflowAmount: 0,
                outflowDate: 0,
                outflowId: await localIdOf(pair.userId, "bank:stripe:tx_purchase"),
            })
        ).resolves.toStrictEqual({ kind: "changed" });
    });

    it("ignores entries dated after the clock plus a day", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await file(t, pair.checking, pair.checkingLease, [paymentOut({ transactedAt: at("2027-01-08T15:00:00Z") })]);
        await file(t, pair.card, pair.cardLease, [paymentIn({ transactedAt: at("2027-01-08T15:00:00Z") })]);

        await expect(suggestionsFor(t, pair)).resolves.toStrictEqual([]);
        await expect(confirmPair(t, pair)).resolves.toStrictEqual({ kind: "changed" });
    });

    it("rejects a confirm after either side was dismissed", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await file(t, pair.checking, pair.checkingLease, [paymentOut()]);
        await file(t, pair.card, pair.cardLease, [paymentIn()]);
        await expect(dismissPair(t, pair)).resolves.toBeTruthy();

        await expect(confirmPair(t, pair)).resolves.toStrictEqual({ kind: "changed" });
        await expect(transfersOf(t)).resolves.toHaveLength(0);
    });

    it("rejects a confirm when a second equal credit arrived", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await file(t, pair.checking, pair.checkingLease, [paymentOut()]);
        await file(t, pair.card, pair.cardLease, [
            paymentIn(),
            paymentIn({ description: "Payment received again", id: "tx_credit_again" }),
        ]);

        await expect(confirmPair(t, pair)).resolves.toStrictEqual({ kind: "changed" });
        await expect(transfersOf(t)).resolves.toHaveLength(0);
    });

    it("rejects a confirm outside the 45-day window on the server's clock", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await file(t, pair.checking, pair.checkingLease, [paymentOut({ transactedAt: at("2026-11-15T15:00:00Z") })]);
        await file(t, pair.card, pair.cardLease, [paymentIn({ transactedAt: at("2026-11-16T15:00:00Z") })]);

        await expect(confirmPair(t, pair)).resolves.toStrictEqual({ kind: "changed" });
        await expect(transfersOf(t)).resolves.toHaveLength(0);
    });

    it("leaves out a recategorized debit and refuses it on confirm", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await file(t, pair.checking, pair.checkingLease, [paymentOut()]);
        const first = await storedEntry(t, pair.userId, await outflowId(pair));
        await t.run((ctx) =>
            ctx.db.patch(first?._id ?? fail("expected the outflow"), { categoryId: "salary", updatedAt: NOW + 10 })
        );
        await file(t, pair.card, pair.cardLease, [paymentIn()]);

        await expect(suggestionsFor(t, pair)).resolves.toStrictEqual([]);
        await expect(confirmPair(t, pair)).resolves.toStrictEqual({ kind: "changed" });
        await expect(transfersOf(t)).resolves.toHaveLength(0);
    });

    it("keeps a recategorized row ineligible after a bank refresh rewrites its record", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await file(t, pair.checking, pair.checkingLease, [paymentOut()]);
        const first = await storedEntry(t, pair.userId, await outflowId(pair));
        await t.run((ctx) =>
            ctx.db.patch(first?._id ?? fail("expected the outflow"), { categoryId: "salary", updatedAt: NOW + 10 })
        );
        // Only the posting stamp moves, so the filer rewrites the record with the row's edited stamp.
        await file(t, pair.checking, pair.checkingLease, [paymentOut({ postedAt: at("2027-01-04T15:00:00Z") })]);
        await file(t, pair.card, pair.cardLease, [paymentIn()]);

        await expect(bankRecord(t, pair.userId, "bank:stripe:tx_payment")).resolves.toMatchObject({
            userEdited: true,
        });
        await expect(suggestionsFor(t, pair)).resolves.toStrictEqual([]);
        await expect(confirmPair(t, pair)).resolves.toStrictEqual({ kind: "changed" });
    });

    it("never suggests a row whose record predates the written stamp", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await file(t, pair.checking, pair.checkingLease, [paymentOut()]);
        await file(t, pair.card, pair.cardLease, [paymentIn()]);
        const record = await bankRecord(t, pair.userId, "bank:stripe:tx_payment");
        if (!record) {
            throw new Error("expected the outflow record");
        }
        // A build before the stamp cannot prove the rest of the row is still the bank's, so it is ineligible rather
        // than falling back to the fields it happens to record.
        await t.run((ctx) =>
            ctx.db.patch(record._id, {
                written: {
                    amount: record.written.amount,
                    categoryId: record.written.categoryId,
                    date: record.written.date,
                    imageKey: record.written.imageKey,
                    note: record.written.note,
                },
            })
        );

        await expect(suggestionsFor(t, pair)).resolves.toStrictEqual([]);
    });

    it("keeps a legacy record ineligible after a refresh stamps nothing", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await file(t, pair.checking, pair.checkingLease, [paymentOut()]);
        await file(t, pair.card, pair.cardLease, [paymentIn()]);
        const record = await bankRecord(t, pair.userId, "bank:stripe:tx_payment");
        if (record === null) {
            throw new Error("expected the outflow record");
        }
        // A record from before the stamp and the category also cannot prove the user left the row alone.
        await t.run((ctx) =>
            ctx.db.patch(record._id, {
                written: { amount: record.written.amount, date: record.written.date, note: record.written.note },
            })
        );
        const row = await storedEntry(t, pair.userId, await outflowId(pair));
        if (row === null) {
            throw new Error("expected the outflow row");
        }
        await t.run((ctx) => ctx.db.patch(row._id, { categoryId: "salary", updatedAt: NOW + 10 }));
        await file(t, pair.checking, pair.checkingLease, [paymentOut({ postedAt: at("2027-01-04T15:00:00Z") })]);

        const refreshed = await bankRecord(t, pair.userId, "bank:stripe:tx_payment");
        expect(refreshed?.written.updatedAt).toBeUndefined();
        expect(refreshed?.userEdited).toBeTruthy();
        await expect(suggestionsFor(t, pair)).resolves.toStrictEqual([]);
    });

    it("leaves a row alone when a dependent split exists", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await file(t, pair.checking, pair.checkingLease, [paymentOut()]);
        await file(t, pair.card, pair.cardLease, [paymentIn()]);
        const outflow = await storedEntry(t, pair.userId, await outflowId(pair));
        await t.run((ctx) =>
            ctx.db.insert("transactionSplits", {
                ...envelope("split-1", pair.userId),
                amount: 12.34,
                categoryId: "groceries",
                sortOrder: 0,
                transactionId: outflow?.localId ?? fail("expected the outflow"),
            })
        );

        await expect(suggestionsFor(t, pair)).resolves.toStrictEqual([]);
    });

    it("undoes the conversion and voids the credit when the bank voids it", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await convertPair(t, pair, 1234);
        const [transfer] = await transfersOf(t);

        await file(t, pair.card, pair.cardLease, [paymentIn({ amountMinor: 0, status: "void" })]);

        await expect(transfersOf(t)).resolves.toMatchObject([
            { deletedAt: expect.any(Number), localId: transfer?.localId },
        ]);
        await expect(storedEntry(t, pair.userId, await outflowId(pair))).resolves.toMatchObject({
            deletedAt: null,
            restoredAt: expect.any(Number),
            transferId: null,
        });
        await expect(storedEntry(t, pair.userId, await inflowId(pair))).resolves.toMatchObject({
            deletedAt: expect.any(Number),
            transferId: null,
        });
        const outflowRecord = await bankRecord(t, pair.userId, "bank:stripe:tx_payment");
        const inflowRecord = await bankRecord(t, pair.userId, "bank:stripe:tx_credit");
        expect(outflowRecord?.transferId).toBeUndefined();
        expect(outflowRecord?.pairedAt).toBeUndefined();
        expect(inflowRecord?.transferId).toBeUndefined();
        expect(inflowRecord?.status).toBe("void");
        await expect(suggestionsFor(t, pair)).resolves.toStrictEqual([]);
    });

    it("undoes the conversion and rewrites the credit when the bank corrects its amount", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await convertPair(t, pair, 10_000);

        await file(t, pair.checking, pair.checkingLease, [paymentOut({ amountMinor: -9000 })]);

        await expect(transfersOf(t)).resolves.toMatchObject([{ deletedAt: expect.any(Number) }]);
        await expect(storedEntry(t, pair.userId, await outflowId(pair))).resolves.toMatchObject({
            amount: 90,
            deletedAt: null,
            transferId: null,
        });
        await expect(storedEntry(t, pair.userId, await inflowId(pair))).resolves.toMatchObject({
            amount: 100,
            deletedAt: null,
            transferId: null,
        });
        await expect(bankRecord(t, pair.userId, "bank:stripe:tx_payment")).resolves.toMatchObject({ amount: 90 });
        await expect(bankRecord(t, pair.userId, "bank:stripe:tx_credit")).resolves.toMatchObject({ amount: 100 });
    });

    it("undoes the conversion when a corrected date breaks the pairing window", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await convertPair(t, pair, 1234);

        await file(t, pair.card, pair.cardLease, [paymentIn({ transactedAt: at("2027-01-09T15:00:00Z") })]);

        await expect(transfersOf(t)).resolves.toMatchObject([{ deletedAt: expect.any(Number) }]);
        await expect(storedEntry(t, pair.userId, await outflowId(pair))).resolves.toMatchObject({
            deletedAt: null,
            transferId: null,
        });
        await expect(storedEntry(t, pair.userId, await inflowId(pair))).resolves.toMatchObject({
            date: at("2027-01-09T15:00:00Z"),
            deletedAt: null,
            transferId: null,
        });
        await expect(suggestionsFor(t, pair)).resolves.toStrictEqual([]);
    });

    it("leaves a transfer the user edited alone when the bank voids a side", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await convertPair(t, pair, 1234);
        const [transfer] = await transfersOf(t);
        await t.run((ctx) =>
            ctx.db.patch(transfer?._id ?? fail("expected the transfer"), {
                note: "Moved it myself",
                updatedAt: (transfer?.updatedAt ?? 0) + 1,
            })
        );

        await file(t, pair.card, pair.cardLease, [paymentIn({ amountMinor: 0, status: "void" })]);

        await expect(transfersOf(t)).resolves.toMatchObject([{ deletedAt: null, note: "Moved it myself" }]);
        await expect(storedEntry(t, pair.userId, await outflowId(pair))).resolves.toMatchObject({
            deletedAt: expect.any(Number),
        });
        await expect(storedEntry(t, pair.userId, await inflowId(pair))).resolves.toMatchObject({
            deletedAt: expect.any(Number),
        });
        await expect(bankRecord(t, pair.userId, "bank:stripe:tx_credit")).resolves.toMatchObject({ status: "void" });
    });

    it("leaves the transfer alone when the other leg's account was disconnected", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await convertPair(t, pair, 1234);
        const [transfer] = await transfersOf(t);

        // Reconnecting starts with both accounts' records gone, so the survivor's pair is no longer whole.
        await t.mutation(internal.banking.removeAccount, { id: pair.card });
        await file(t, pair.checking, pair.checkingLease, [paymentOut({ amountMinor: -9000 })]);

        await expect(transfersOf(t)).resolves.toMatchObject([{ deletedAt: null, localId: transfer?.localId }]);
        await expect(storedEntry(t, pair.userId, await outflowId(pair))).resolves.toMatchObject({
            deletedAt: expect.any(Number),
            transferId: transfer?.localId,
        });
    });

    it("answers a restored converted original with a newer tombstone every client pulls", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await grantPro(t, pair.owner);
        await convertPair(t, pair, 1234);
        const [transfer] = await transfersOf(t);
        const out = await storedRowOrFail(t, pair, await outflowId(pair));
        const restoredAt = (out.deletedAt ?? 0) + 1000;

        await expect(restoreFromPhone(t, pair, out.localId, restoredAt)).resolves.toMatchObject({
            accepted: 0,
            skipped: 1,
        });

        const stored = await storedRowOrFail(t, pair, out.localId);
        expect(stored).toMatchObject({ transferId: transfer?.localId });
        // The era is what a restore is judged by, and it now beats the client's: at the same era a tombstone wins.
        expect(stored.deletedAt).toBeGreaterThanOrEqual(restoredAt);
        expect(stored.seq).toBeGreaterThan(out.seq);
        expect(stored.updatedAt).toBeGreaterThan(out.updatedAt);
        const page = await authenticatedAs(t, pair.owner).query(api.sync.pullSince, { cursor: 0 });
        expect(page.rows.find((row) => row.table === "transactions" && row.localId === out.localId)).toMatchObject({
            deletedAt: stored.deletedAt,
            fields: { transferId: transfer?.localId },
        });
    });

    it("re-emits the tombstone when a stale backup re-queues a converted original live", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await grantPro(t, pair.owner);
        await convertPair(t, pair, 1234);
        const [transfer] = await transfersOf(t);
        const out = await storedRowOrFail(t, pair, await outflowId(pair));

        await expect(
            authenticatedAs(t, pair.owner).mutation(api.sync.push, {
                deviceId: "backup",
                rows: [
                    {
                        deletedAt: null,
                        fields: phoneFields(out, null),
                        localId: out.localId,
                        table: "transactions",
                        updatedAt: out.updatedAt - 5,
                    },
                ],
            })
        ).resolves.toMatchObject({ accepted: 0, skipped: 1 });

        const stored = await storedRowOrFail(t, pair, out.localId);
        expect(stored.deletedAt).toStrictEqual(expect.any(Number));
        expect(stored.transferId).toBe(transfer?.localId);
        expect(stored.seq).toBeGreaterThan(out.seq);
        // The old row lost anyway; the fresh tombstone is what stops the phone from staying live.
        const page = await authenticatedAs(t, pair.owner).query(api.sync.pullSince, { cursor: out.seq });
        expect(page.rows.find((row) => row.table === "transactions" && row.localId === out.localId)).toMatchObject({
            deletedAt: stored.deletedAt,
            seq: stored.seq,
        });
    });

    it("refuses an offline edit and delete of a converted original so the undo restores the stored amount", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await grantPro(t, pair.owner);
        await convertPair(t, pair, 10_000);
        const out = await storedRowOrFail(t, pair, await outflowId(pair));

        await expect(
            authenticatedAs(t, pair.owner).mutation(api.sync.push, {
                deviceId: "phone",
                rows: [
                    {
                        deletedAt: (out.deletedAt ?? 0) + 500,
                        fields: { ...phoneFields(out, null), amount: 125 },
                        localId: out.localId,
                        table: "transactions",
                        updatedAt: out.updatedAt + 5,
                    },
                ],
            })
        ).resolves.toMatchObject({ accepted: 0, skipped: 1 });

        await expect(storedEntry(t, pair.userId, out.localId)).resolves.toMatchObject({
            amount: 100,
            deletedAt: expect.any(Number),
        });

        // The bank voids the credit, which undoes the conversion and lifts the stored row, not the offline edit.
        await file(t, pair.card, pair.cardLease, [paymentIn({ amountMinor: 0, status: "void" })]);

        await expect(storedEntry(t, pair.userId, out.localId)).resolves.toMatchObject({
            amount: 100,
            deletedAt: null,
            transferId: null,
        });
    });

    it("still refuses a restore after the bank account is disconnected", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await grantPro(t, pair.owner);
        await convertPair(t, pair, 1234);
        const [transfer] = await transfersOf(t);
        const out = await storedRowOrFail(t, pair, await outflowId(pair));
        await t.mutation(internal.banking.removeAccount, { id: pair.card });
        await expect(t.run((ctx) => ctx.db.query("convertedPayments").collect())).resolves.toHaveLength(2);

        await expect(restoreFromPhone(t, pair, out.localId, (out.deletedAt ?? 0) + 1000)).resolves.toMatchObject({
            accepted: 0,
            skipped: 1,
        });
        await expect(storedEntry(t, pair.userId, out.localId)).resolves.toMatchObject({
            deletedAt: expect.any(Number),
            transferId: transfer?.localId,
        });
    });

    it("re-emits one tombstone for a batch that repeats a converted original", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await grantPro(t, pair.owner);
        await convertPair(t, pair, 1234);
        const out = await storedRowOrFail(t, pair, await outflowId(pair));
        const before = await nextSeqOf(t, pair.userId);
        const stale = {
            deletedAt: null,
            fields: phoneFields(out, null),
            localId: out.localId,
            table: "transactions" as const,
            updatedAt: out.updatedAt - 5,
        };

        await expect(
            authenticatedAs(t, pair.owner).mutation(api.sync.push, {
                deviceId: "backup",
                rows: [stale, { ...stale, deletedAt: (out.deletedAt ?? 0) + 200 }],
            })
        ).resolves.toMatchObject({
            accepted: 0,
            nextSeq: (before?.nextSeq ?? 0) + 1,
            skipped: 2,
        });
    });

    it("never lowers a converted original's era when a stale copy follows a fast-clock push", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await grantPro(t, pair.owner);
        await convertPair(t, pair, 1234);
        const out = await storedRowOrFail(t, pair, await outflowId(pair));
        const fastEra = (out.deletedAt ?? 0) + 100_000;

        await restoreFromPhone(t, pair, out.localId, fastEra);
        await restoreFromPhone(t, pair, out.localId, (out.deletedAt ?? 0) + 1);

        // The device that pulled the fast era must still accept the undo's restore, which stamps past this one.
        const stored = await storedRowOrFail(t, pair, out.localId);
        expect(stored.deletedAt ?? 0).toBeGreaterThanOrEqual(fastEra);
    });

    it("lifts the era for every repeat of a converted original in one batch", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await grantPro(t, pair.owner);
        await convertPair(t, pair, 1234);
        const out = await storedRowOrFail(t, pair, await outflowId(pair));
        const low = (out.deletedAt ?? 0) + 1;
        const high = (out.deletedAt ?? 0) + 100_000;
        const row = {
            deletedAt: low,
            fields: phoneFields(out, null),
            localId: out.localId,
            table: "transactions" as const,
            updatedAt: out.updatedAt + 1,
        };

        await authenticatedAs(t, pair.owner).mutation(api.sync.push, {
            deviceId: "phone",
            rows: [row, { ...row, deletedAt: high }],
        });

        const stored = await storedRowOrFail(t, pair, out.localId);
        expect(stored.deletedAt ?? 0).toBeGreaterThanOrEqual(high);
    });

    it("accepts a backup restore of a transfer fee, which has no converted payment record", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await grantPro(t, pair.owner);
        await insertEntry(
            t,
            transactionRow(pair.userId, "fee-1", {
                deletedAt: NOW - 1000,
                feeForId: "purchase-1",
                transferId: "transfer-1",
            })
        );

        // The fee carries the transfer's id like the originals do, yet no conversion owns it.
        await expect(restoreFromPhone(t, pair, "fee-1", NOW, "transfer-1")).resolves.toMatchObject({
            accepted: 1,
            skipped: 0,
        });
        await expect(storedEntry(t, pair.userId, "fee-1")).resolves.toMatchObject({
            deletedAt: null,
            transferId: "transfer-1",
        });
    });

    it("keeps the transfer id when an offline delete of a converted original lands", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        await grantPro(t, pair.owner);
        await convertPair(t, pair, 1234);
        const [transfer] = await transfersOf(t);
        const out = await storedRowOrFail(t, pair, await outflowId(pair));
        const deletedAt = (out.deletedAt ?? 0) + 500;

        await expect(deleteFromPhone(t, pair, out.localId, deletedAt, out.updatedAt + 5)).resolves.toMatchObject({
            accepted: 0,
            skipped: 1,
        });

        // The payload said null, but the conversion still owns the row, so Recently Deleted keeps hiding it.
        await expect(storedEntry(t, pair.userId, out.localId)).resolves.toMatchObject({
            deletedAt,
            transferId: transfer?.localId,
        });
    });

    it("does not suggest once an equal debit falls past the entry cap", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        // The older twin is still inside the window, but the page fills with newer entries before reaching it, so
        // the checking account's coverage is incomplete and nothing filed into it may pair.
        await file(t, pair.checking, pair.checkingLease, [
            paymentOut({ id: "tx_payment_old", transactedAt: at("2026-12-29T15:00:00Z") }),
        ]);
        await t.run(async (ctx) => {
            for (let index = 0; index < 199; index += 1) {
                await ctx.db.insert("bankEntries", {
                    amount: 5 + index,
                    bankAccountId: pair.checking,
                    date: NOW + 2 * 86_400_000 + index,
                    key: `bank:stripe:filler_${index}`,
                    localId: `filler_${index}`,
                    note: "Filler",
                    origin: "filed",
                    status: "pending",
                    userId: pair.userId,
                    written: { amount: 5 + index, date: NOW + 2 * 86_400_000 + index, note: "Filler" },
                });
            }
        });
        await file(t, pair.checking, pair.checkingLease, [paymentOut()]);
        await file(t, pair.card, pair.cardLease, [paymentIn()]);

        await expect(suggestionsFor(t, pair)).resolves.toStrictEqual([]);
    });

    it("suggests nothing when one of two checking accounts hits the entry cap", async () => {
        const t = setup();
        const pair = await seedPaymentPair(t);
        const other = await insertBank(t, pair.userId, {
            accountId: "acct_checking_b",
            filesInto: "checking",
            kind: "cash",
            last4: "1111",
            name: "Checking B",
        });
        const otherLease = await claimLease(t, other);
        await file(t, pair.checking, pair.checkingLease, [paymentOut()]);
        await file(t, other, otherLease, [
            paymentOut({ accountId: "acct_checking_b", id: "tx_payment_b", transactedAt: at("2026-12-29T15:00:00Z") }),
        ]);
        // The second account's page fills with newer entries, so the equal debit it holds may not be all it has.
        await t.run(async (ctx) => {
            for (let index = 0; index < 199; index += 1) {
                await ctx.db.insert("bankEntries", {
                    amount: 5 + index,
                    bankAccountId: other,
                    date: NOW + 2 * 86_400_000 + index,
                    key: `bank:stripe:other_filler_${index}`,
                    localId: `other_filler_${index}`,
                    note: "Filler",
                    origin: "filed",
                    status: "pending",
                    userId: pair.userId,
                    written: { amount: 5 + index, date: NOW + 2 * 86_400_000 + index, note: "Filler" },
                });
            }
        });
        await file(t, pair.card, pair.cardLease, [paymentIn()]);

        await expect(suggestionsFor(t, pair)).resolves.toStrictEqual([]);
        await expect(confirmPair(t, pair)).resolves.toStrictEqual({ kind: "changed" });
        await expect(transfersOf(t)).resolves.toHaveLength(0);
    });
});
describe("bank transaction linking", () => {
    beforeEach(() => {
        vi.useFakeTimers({ now: NOW });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("links the Apple Pay row the user already logged instead of filing a second one", async () => {
        const t = setup();
        await seedLedger(t, "user-1");
        await insertEntry(
            t,
            transactionRow("user-1", "apple-pay", {
                date: at("2027-01-02T15:00:00Z"),
                day: at("2027-01-02T00:00:00Z"),
            })
        );
        const id = await insertBank(t, "user-1");
        const lease = await claimLease(t, id);

        await file(t, id, lease, [bank()]);

        const rows = await t.run((ctx) => ctx.db.query("transactions").collect());
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({
            amount: 12.34,
            categoryId: "groceries",
            date: at("2027-01-02T15:00:00Z"),
            deviceId: "phone",
            localId: "apple-pay",
            note: "Coffee",
            updatedAt: 1,
        });
        await expect(bankRecord(t, "user-1", "bank:stripe:tx_1")).resolves.toMatchObject({
            localId: "apple-pay",
            origin: "linked",
        });
        expect((await nextSeqOf(t, "user-1"))?.nextSeq).toBe(1000);
    });

    it("links a split expense by its loans to the full bank charge instead of filing another", async () => {
        const t = setup();
        await seedLedger(t, "user-1", {
            accounts: [accountRow("user-1", "checking"), accountRow("user-1", "ana", { kind: "person" })],
        });
        await insertEntry(
            t,
            transactionRow("user-1", "dinner", {
                amount: 20,
                amountUsd: 20,
                date: at("2027-01-03T15:00:00Z"),
                day: at("2027-01-03T00:00:00Z"),
                note: "Dinner",
            })
        );
        await t.run((ctx) =>
            ctx.db.insert("transfers", {
                ...envelope("dinner-loan", "user-1"),
                date: at("2027-01-03T15:00:00Z"),
                dateCreated: at("2027-01-03T15:00:00Z"),
                day: at("2027-01-03T00:00:00Z"),
                exchangeRate: 1,
                exchangeRateType: null,
                fromAccountId: "checking",
                fromAmount: 40,
                fromAmountUsd: 40,
                fromCurrency: "USD",
                installmentPlanId: null,
                month: at("2027-01-01T00:00:00Z"),
                note: "Dinner",
                splitForId: "dinner",
                toAccountId: "ana",
                toAmount: 40,
                toAmountUsd: 40,
                toCurrency: "USD",
            })
        );
        const id = await insertBank(t, "user-1");
        const lease = await claimLease(t, id);

        await file(t, id, lease, [bank({ amountMinor: -6000, description: "Dinner" })]);

        await expect(t.run((ctx) => ctx.db.query("transactions").collect())).resolves.toHaveLength(1);
        await expect(storedEntry(t, "user-1", "dinner")).resolves.toMatchObject({ amount: 20 });
        await expect(bankRecord(t, "user-1", "bank:stripe:tx_1")).resolves.toMatchObject({
            localId: "dinner",
            origin: "linked",
        });

        await file(t, id, lease, [bank({ amountMinor: -7000, description: "Dinner" })]);

        await expect(storedEntry(t, "user-1", "dinner")).resolves.toMatchObject({ amount: 20 });
    });

    it("files a new row when the user's row is outside the match window", async () => {
        const t = setup();
        await seedLedger(t, "user-1");
        await insertEntry(
            t,
            transactionRow("user-1", "old-coffee", {
                date: at("2026-12-29T15:00:00Z"),
                day: at("2026-12-29T00:00:00Z"),
            })
        );
        const id = await insertBank(t, "user-1");
        const lease = await claimLease(t, id);

        await file(t, id, lease, [bank()]);

        await expect(t.run((ctx) => ctx.db.query("transactions").collect())).resolves.toHaveLength(2);
        await expect(bankRecord(t, "user-1", "bank:stripe:tx_1")).resolves.toMatchObject({
            localId: await localIdOf("user-1", "bank:stripe:tx_1"),
            origin: "filed",
        });
        expect((await nextSeqOf(t, "user-1"))?.nextSeq).toBe(1001);
    });

    it("files a new row when the currency or the direction differs", async () => {
        const t = setup();
        await seedLedger(t, "user-1");
        await insertEntry(
            t,
            transactionRow("user-1", "apple-pay", {
                date: at("2027-01-02T15:00:00Z"),
                day: at("2027-01-02T00:00:00Z"),
            })
        );
        const id = await insertBank(t, "user-1");
        const lease = await claimLease(t, id);

        await file(t, id, lease, [bank({ currency: "EUR", id: "tx_1" }), bank({ amountMinor: 1234, id: "tx_2" })]);

        await expect(t.run((ctx) => ctx.db.query("transactions").collect())).resolves.toHaveLength(3);
        await expect(bankRecord(t, "user-1", "bank:stripe:tx_1")).resolves.toMatchObject({ origin: "filed" });
        await expect(bankRecord(t, "user-1", "bank:stripe:tx_2")).resolves.toMatchObject({ origin: "filed" });
    });

    it("leaves a row already linked to one bank transaction alone", async () => {
        const t = setup();
        await seedLedger(t, "user-1");
        await insertEntry(
            t,
            transactionRow("user-1", "apple-pay", {
                date: at("2027-01-02T15:00:00Z"),
                day: at("2027-01-02T00:00:00Z"),
            })
        );
        const id = await insertBank(t, "user-1");
        const lease = await claimLease(t, id);

        await file(t, id, lease, [bank({ id: "tx_1" })]);
        await file(t, id, lease, [bank({ id: "tx_2" })]);

        await expect(t.run((ctx) => ctx.db.query("transactions").collect())).resolves.toHaveLength(2);
        await expect(bankRecord(t, "user-1", "bank:stripe:tx_1")).resolves.toMatchObject({
            localId: "apple-pay",
            origin: "linked",
        });
        await expect(bankRecord(t, "user-1", "bank:stripe:tx_2")).resolves.toMatchObject({
            localId: await localIdOf("user-1", "bank:stripe:tx_2"),
            origin: "filed",
        });
    });

    it("prefers the merchant match over a closer date", async () => {
        const t = setup();
        await seedLedger(t, "user-1");
        await insertEntry(
            t,
            transactionRow("user-1", "bookstore", {
                date: at("2027-01-03T15:00:00Z"),
                day: at("2027-01-03T00:00:00Z"),
                note: "Bookstore",
            })
        );
        await insertEntry(
            t,
            transactionRow("user-1", "coffee", {
                date: at("2027-01-01T15:00:00Z"),
                day: at("2027-01-01T00:00:00Z"),
                note: "Blue Coffee",
            })
        );
        const id = await insertBank(t, "user-1");
        const lease = await claimLease(t, id);

        await file(t, id, lease, [bank()]);

        await expect(t.run((ctx) => ctx.db.query("transactions").collect())).resolves.toHaveLength(2);
        await expect(bankRecord(t, "user-1", "bank:stripe:tx_1")).resolves.toMatchObject({
            localId: "coffee",
            origin: "linked",
        });
        await expect(storedEntry(t, "user-1", "bookstore")).resolves.toMatchObject({
            date: at("2027-01-03T15:00:00Z"),
            note: "Bookstore",
        });
    });

    it("files a linked row into the bank's account and gives it a fresh seq", async () => {
        const t = setup();
        await seedLedger(t, "user-1");
        await insertEntry(
            t,
            transactionRow("user-1", "apple-pay", {
                accountId: null,
                date: at("2027-01-02T15:00:00Z"),
                day: at("2027-01-02T00:00:00Z"),
                updatedAt: 5,
            })
        );
        const id = await insertBank(t, "user-1");
        const lease = await claimLease(t, id);

        await file(t, id, lease, [bank()]);

        await expect(storedEntry(t, "user-1", "apple-pay")).resolves.toMatchObject({
            accountId: "checking",
            amount: 12.34,
            date: at("2027-01-02T15:00:00Z"),
            seq: 1000,
            updatedAt: 7,
        });
        expect((await nextSeqOf(t, "user-1"))?.nextSeq).toBe(1001);
        await expect(bankRecord(t, "user-1", "bank:stripe:tx_1")).resolves.toMatchObject({
            localId: "apple-pay",
            origin: "linked",
        });
    });

    it("alerts a live phone on the first filing however many switched-off rows sit before it", async () => {
        const t = setup();
        const owner = await seedProUser(t);
        await seedLedger(t, owner.userId);
        const day = 24 * 60 * 60 * 1000;
        await t.run(async (ctx) => {
            for (let index = 0; index < 20; index += 1) {
                await ctx.db.insert("reviewPushTargets", {
                    alertedAt: NOW - 2 * day,
                    deviceId: `old-${index}`,
                    environment: "production",
                    userId: owner.userId,
                });
                await ctx.db.insert("reviewPushTargets", {
                    alertedAt: NOW - 1000,
                    deviceId: `fresh-${index}`,
                    environment: "production",
                    userId: owner.userId,
                });
            }
            await ctx.db.insert("reviewPushTargets", {
                deviceId: "phone",
                environment: "production",
                token: "a".repeat(64),
                userId: owner.userId,
            });
        });
        const id = await insertBank(t, owner.userId);
        const lease = await claimLease(t, id);

        await file(t, id, lease, [bank({ id: "tx_a" })]);

        const rows = await t.run((ctx) => ctx.db.query("reviewPushTargets").collect());
        expect(rows.filter((row) => row.deviceId.startsWith("old-"))).toHaveLength(0);
        expect(rows.filter((row) => row.deviceId.startsWith("fresh-"))).toHaveLength(20);
        expect(rows.find((row) => row.deviceId === "phone")?.alertedAt).toBeGreaterThanOrEqual(NOW);
    });

    it("keeps the bank's account link when a phone confirms the auto-logged row it never refreshed", async () => {
        const t = setup();
        const owner = await seedProUser(t);
        await seedLedger(t, owner.userId);
        await insertEntry(
            t,
            transactionRow(owner.userId, "apple-pay", {
                accountId: null,
                date: at("2027-01-02T15:00:00Z"),
                day: at("2027-01-02T00:00:00Z"),
                unreviewed: true,
                updatedAt: 5,
            })
        );
        const before = await storedEntry(t, owner.userId, "apple-pay");
        if (!before) {
            throw new Error("expected the logged entry");
        }
        const id = await insertBank(t, owner.userId);
        await file(t, id, await claimLease(t, id), [bank()]);

        await authenticatedAs(t, owner).mutation(api.sync.push, {
            deviceId: "tablet",
            rows: [
                {
                    deletedAt: null,
                    fields: { ...phoneFields(before, null), unreviewed: false },
                    localId: "apple-pay",
                    table: "transactions",
                    updatedAt: before.updatedAt + 1,
                },
            ],
        });

        await expect(storedEntry(t, owner.userId, "apple-pay")).resolves.toMatchObject({ accountId: "checking" });
    });

    it("settles a repriced subscription occurrence instead of filing a second charge", async () => {
        const t = setup();
        await seedLedger(t, "user-1");
        await insertEntry(
            t,
            transactionRow("user-1", "streaming", {
                amount: 9.99,
                amountUsd: 9.99,
                date: at("2027-01-01T15:00:00Z"),
                day: at("2027-01-01T00:00:00Z"),
                note: "Streaming",
                onceRecurring: true,
                recurringType: 3,
                updatedAt: 7,
            })
        );
        const id = await insertBank(t, "user-1");
        const lease = await claimLease(t, id);

        await file(t, id, lease, [bank({ amountMinor: -1299, description: "Streaming" })]);

        await expect(t.run((ctx) => ctx.db.query("transactions").collect())).resolves.toHaveLength(1);
        await expect(storedEntry(t, "user-1", "streaming")).resolves.toMatchObject({
            amount: 12.99,
            amountUsd: 12.99,
            date: at("2027-01-03T15:00:00Z"),
            day: at("2027-01-03T00:00:00Z"),
            month: at("2027-01-01T00:00:00Z"),
            note: "Streaming",
            seq: 1000,
            updatedAt: 9,
        });
        await expect(bankRecord(t, "user-1", "bank:stripe:tx_1")).resolves.toMatchObject({
            amount: 12.99,
            date: at("2027-01-03T15:00:00Z"),
            localId: "streaming",
            origin: "linked",
        });
        expect((await nextSeqOf(t, "user-1"))?.nextSeq).toBe(1001);
    });

    it("files a new row when a price change is not the same merchant", async () => {
        const t = setup();
        await seedLedger(t, "user-1");
        await insertEntry(
            t,
            transactionRow("user-1", "streaming", {
                amount: 9.99,
                amountUsd: 9.99,
                date: at("2027-01-01T15:00:00Z"),
                day: at("2027-01-01T00:00:00Z"),
                note: "Streaming",
                onceRecurring: true,
                recurringType: 3,
            })
        );
        const id = await insertBank(t, "user-1");
        const lease = await claimLease(t, id);

        await file(t, id, lease, [bank({ amountMinor: -1299, description: "Coffee" })]);

        await expect(t.run((ctx) => ctx.db.query("transactions").collect())).resolves.toHaveLength(2);
        await expect(bankRecord(t, "user-1", "bank:stripe:tx_1")).resolves.toMatchObject({
            localId: await localIdOf("user-1", "bank:stripe:tx_1"),
            origin: "filed",
        });
    });

    it("files a new row when the merchant only shares a word with a recurring one", async () => {
        const t = setup();
        await seedLedger(t, "user-1");
        await insertEntry(
            t,
            transactionRow("user-1", "apple", {
                amount: 8,
                amountUsd: 8,
                date: at("2027-01-01T15:00:00Z"),
                day: at("2027-01-01T00:00:00Z"),
                note: "Apple",
                onceRecurring: true,
                recurringType: 3,
            })
        );
        const id = await insertBank(t, "user-1");
        const lease = await claimLease(t, id);

        await file(t, id, lease, [bank({ amountMinor: -1200, description: "Pineapple" })]);

        await expect(storedEntry(t, "user-1", "apple")).resolves.toMatchObject({
            amount: 8,
            date: at("2027-01-01T15:00:00Z"),
        });
        await expect(bankRecord(t, "user-1", "bank:stripe:tx_1")).resolves.toMatchObject({
            localId: await localIdOf("user-1", "bank:stripe:tx_1"),
            origin: "filed",
        });
        await expect(t.run((ctx) => ctx.db.query("transactions").collect())).resolves.toHaveLength(2);
    });

    it("files a repriced subscription into the bank's account when the row had none", async () => {
        const t = setup();
        await seedLedger(t, "user-1");
        await insertEntry(
            t,
            transactionRow("user-1", "streaming", {
                accountId: null,
                amount: 9.99,
                amountUsd: 9.99,
                date: at("2027-01-01T15:00:00Z"),
                day: at("2027-01-01T00:00:00Z"),
                note: "Streaming",
                onceRecurring: true,
                recurringType: 3,
            })
        );
        const id = await insertBank(t, "user-1");
        const lease = await claimLease(t, id);

        await file(t, id, lease, [bank({ amountMinor: -1299, description: "Streaming" })]);

        await expect(storedEntry(t, "user-1", "streaming")).resolves.toMatchObject({
            accountId: "checking",
            amount: 12.99,
            date: at("2027-01-03T15:00:00Z"),
        });
        await expect(bankRecord(t, "user-1", "bank:stripe:tx_1")).resolves.toMatchObject({
            localId: "streaming",
            origin: "linked",
            written: { amount: 12.99, date: at("2027-01-03T15:00:00Z"), note: "Streaming" },
        });
    });

    it("never deletes a linked row on void but still deletes a filed one", async () => {
        const t = setup();
        await seedLedger(t, "user-1");
        await insertEntry(
            t,
            transactionRow("user-1", "apple-pay", {
                date: at("2027-01-02T15:00:00Z"),
                day: at("2027-01-02T00:00:00Z"),
            })
        );
        const id = await insertBank(t, "user-1");
        const lease = await claimLease(t, id);
        await file(t, id, lease, [bank({ id: "tx_1" })]);
        await file(t, id, lease, [bank({ amountMinor: -500, description: "Lunch", id: "tx_2" })]);

        await file(t, id, lease, [bank({ amountMinor: 0, id: "tx_1", status: "void" })]);
        await file(t, id, lease, [bank({ amountMinor: 0, id: "tx_2", status: "void" })]);

        const linkedRow = await storedEntry(t, "user-1", "apple-pay");
        expect(linkedRow?.deletedAt).toBeNull();
        const filedRow = await storedEntry(t, "user-1", await localIdOf("user-1", "bank:stripe:tx_2"));
        expect(filedRow?.deletedAt).toBeGreaterThanOrEqual(NOW);
        await expect(bankRecord(t, "user-1", "bank:stripe:tx_1")).resolves.toMatchObject({
            localId: "apple-pay",
            origin: "linked",
            status: "void",
        });
        await expect(bankRecord(t, "user-1", "bank:stripe:tx_2")).resolves.toMatchObject({
            origin: "filed",
            status: "void",
        });
    });

    it("moves a linked row's amount with the bank but keeps the date the user logged", async () => {
        const t = setup();
        await seedLedger(t, "user-1");
        await insertEntry(
            t,
            transactionRow("user-1", "apple-pay", {
                date: at("2027-01-02T15:00:00Z"),
                day: at("2027-01-02T00:00:00Z"),
            })
        );
        const id = await insertBank(t, "user-1");
        const lease = await claimLease(t, id);
        await file(t, id, lease, [bank({ amountMinor: -1234, status: "pending" })]);

        await file(t, id, lease, [bank({ amountMinor: -1500, status: "posted" })]);

        await expect(storedEntry(t, "user-1", "apple-pay")).resolves.toMatchObject({
            amount: 15,
            amountUsd: 15,
            date: at("2027-01-02T15:00:00Z"),
            day: at("2027-01-02T00:00:00Z"),
            seq: 1000,
            updatedAt: 3,
        });
        await expect(bankRecord(t, "user-1", "bank:stripe:tx_1")).resolves.toMatchObject({
            amount: 15,
            date: at("2027-01-03T15:00:00Z"),
            origin: "linked",
        });
        expect((await nextSeqOf(t, "user-1"))?.nextSeq).toBe(1001);
    });
});

const fail = (message: string): never => {
    throw new Error(message);
};

describe("bank filing guards", () => {
    beforeEach(() => {
        vi.useFakeTimers({ now: NOW });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("files nothing under a lease the account no longer holds", async () => {
        const t = setup();
        await seedLedger(t, "user-1");
        const id = await insertBank(t, "user-1");
        await claimLease(t, id);

        await expect(file(t, id, "another-pull", [bank()])).resolves.toBeFalsy();

        await expect(t.run((ctx) => ctx.db.query("transactions").collect())).resolves.toHaveLength(0);
        await expect(t.run((ctx) => ctx.db.query("bankEntries").collect())).resolves.toHaveLength(0);
    });

    it("files nothing for an account whose user is being deleted", async () => {
        const t = setup();
        await seedLedger(t, "user-1");
        const id = await insertBank(t, "user-1");
        const lease = await claimLease(t, id);
        await t.run((ctx) =>
            ctx.db.insert("accountDeletionJobs", accountDeletionJob("user-1", { expiresAt: NOW + 60_000 }))
        );

        await expect(file(t, id, lease, [bank()])).resolves.toBeFalsy();

        await expect(t.run((ctx) => ctx.db.query("transactions").collect())).resolves.toHaveLength(0);
        await expect(t.run((ctx) => ctx.db.query("bankEntries").collect())).resolves.toHaveLength(0);
    });

    it("keeps the cursor when the user has no synced ledger", async () => {
        configureStripe();
        const t = setup();
        const owner = await seedProUser(t);
        await seedLedger(t, owner.userId, { sync: false });
        const id = await insertBank(t, owner.userId);
        vi.stubGlobal("fetch", stripeFetch());

        await expect(t.action(internal.banking.pull, { id })).resolves.toBeNull();

        const row = await t.run((ctx) => ctx.db.get(id));
        expect(row?.cursor).toBeUndefined();
        expect(row?.pullLease).toBeUndefined();
        await expect(t.run((ctx) => ctx.db.query("transactions").collect())).resolves.toHaveLength(0);
        await expect(t.run((ctx) => ctx.db.query("syncState").collect())).resolves.toHaveLength(0);
    });
});

describe("bank accounts", () => {
    beforeEach(() => {
        vi.useFakeTimers({ now: NOW });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("answers a signed-out live query with null, never an empty bank list", async () => {
        const t = setup();
        const owner = await seedAuthUser(t);
        await seedLedger(t, owner.userId);
        await insertBank(t, owner.userId);

        await expect(
            authenticatedAs(t, { ...owner, sessionId: "revoked" }).query(api.banking.overviewV2, {})
        ).resolves.toBeNull();
        await expect(t.query(api.banking.overviewV2, {})).resolves.toBeNull();
        await expect(
            authenticatedAs(t, { ...owner, sessionId: "revoked" }).query(api.banking.overview, {})
        ).rejects.toThrow();
    });

    it("creates an account at link time when no ledger account matches by name", async () => {
        const t = setup();
        const owner = await seedAuthUser(t);
        await seedLedger(t, owner.userId);

        await t.mutation(internal.banking.saveAccounts, {
            accounts: [linkedAccount()],
            grant: null,
            provider: "stripe",
            repair: false,
            userId: owner.userId,
        });

        const localId = await localIdOf(owner.userId, "bank-account:stripe:acct_1");
        const row = await t.run((ctx) =>
            ctx.db
                .query("bankAccounts")
                .withIndex("by_provider_and_accountId", (q) => q.eq("provider", "stripe").eq("accountId", "acct_1"))
                .unique()
        );
        expect(row?.filesInto).toBe(localId);
        const created = await t.run((ctx) =>
            ctx.db
                .query("accounts")
                .withIndex("by_user_and_localId", (q) => q.eq("userId", owner.userId).eq("localId", localId))
                .unique()
        );
        expect(created).toMatchObject({
            currency: "USD",
            deviceId: "bank",
            kind: "liability",
            name: "Chase Sapphire ••9999",
            seq: 1000,
        });
        expect(created?.updatedAt).toBeGreaterThanOrEqual(NOW);
        expect((await nextSeqOf(t, owner.userId))?.nextSeq).toBe(1001);
    });

    it("creates a new account for a card that only shares its bank with a ledger account", async () => {
        const t = setup();
        const owner = await seedAuthUser(t);
        await seedLedger(t, owner.userId, {
            accounts: [accountRow(owner.userId, "chase-checking", { name: "Chase Checking" })],
        });

        await t.mutation(internal.banking.saveAccounts, {
            accounts: [linkedAccount()],
            grant: null,
            provider: "stripe",
            repair: false,
            userId: owner.userId,
        });

        const localId = await localIdOf(owner.userId, "bank-account:stripe:acct_1");
        const row = await t.run((ctx) =>
            ctx.db
                .query("bankAccounts")
                .withIndex("by_provider_and_accountId", (q) => q.eq("provider", "stripe").eq("accountId", "acct_1"))
                .unique()
        );
        expect(row?.filesInto).toBe(localId);
        const created = await t.run((ctx) =>
            ctx.db
                .query("accounts")
                .withIndex("by_user_and_localId", (q) => q.eq("userId", owner.userId).eq("localId", localId))
                .unique()
        );
        expect(created).toMatchObject({ kind: "liability", name: "Chase Sapphire ••9999" });
        await expect(t.run((ctx) => ctx.db.query("accounts").collect())).resolves.toHaveLength(2);
    });

    it("files into a ledger account that keeps the card's last four digits", async () => {
        const t = setup();
        const owner = await seedAuthUser(t);
        await seedLedger(t, owner.userId, {
            accounts: [accountRow(owner.userId, "sapphire", { name: "Sapphire 9999" })],
        });

        await t.mutation(internal.banking.saveAccounts, {
            accounts: [linkedAccount()],
            grant: null,
            provider: "stripe",
            repair: false,
            userId: owner.userId,
        });

        const row = await t.run((ctx) =>
            ctx.db
                .query("bankAccounts")
                .withIndex("by_provider_and_accountId", (q) => q.eq("provider", "stripe").eq("accountId", "acct_1"))
                .unique()
        );
        expect(row?.filesInto).toBe("sapphire");
        await expect(t.run((ctx) => ctx.db.query("accounts").collect())).resolves.toHaveLength(1);
    });

    it("files into a ledger account whose name matches and never creates a second one on relink", async () => {
        const t = setup();
        const owner = await seedAuthUser(t);
        await seedLedger(t, owner.userId);
        const linked: BankAccount = {
            balance: null,
            balances: false,
            id: "acct_1",
            connection: "acct_1",
            institution: "Bank",
            kind: "cash",
            last4: "4242",
            name: "checking",
            status: "active",
        };
        await t.mutation(internal.banking.saveAccounts, {
            accounts: [linked],
            grant: null,
            provider: "stripe",
            repair: false,
            userId: owner.userId,
        });

        const row = await t.run((ctx) =>
            ctx.db
                .query("bankAccounts")
                .withIndex("by_provider_and_accountId", (q) => q.eq("provider", "stripe").eq("accountId", "acct_1"))
                .unique()
        );
        expect(row?.filesInto).toBe("checking");
        await expect(t.run((ctx) => ctx.db.query("accounts").collect())).resolves.toHaveLength(1);

        await t.mutation(internal.banking.removeAccount, { id: row?._id ?? fail("expected a linked account") });
        await t.mutation(internal.banking.saveAccounts, {
            accounts: [linked],
            grant: null,
            provider: "stripe",
            repair: false,
            userId: owner.userId,
        });

        await expect(t.run((ctx) => ctx.db.query("accounts").collect())).resolves.toHaveLength(1);
        const relinked = await t.run((ctx) =>
            ctx.db
                .query("bankAccounts")
                .withIndex("by_provider_and_accountId", (q) => q.eq("provider", "stripe").eq("accountId", "acct_1"))
                .unique()
        );
        expect(relinked?.filesInto).toBe("checking");
    });

    it("creates its own account when another live feed already files into the match", async () => {
        const t = setup();
        const owner = await seedAuthUser(t);
        await seedLedger(t, owner.userId, {
            accounts: [accountRow(owner.userId, "checking", { name: "Chase Checking" })],
        });
        await insertBank(t, owner.userId, {
            accountId: "acct_stripe",
            filesInto: "checking",
            name: "Chase Checking",
            last4: "4242",
            provider: "stripe",
        });

        await t.mutation(internal.banking.saveAccounts, {
            accounts: [
                {
                    balance: null,
                    balances: false,
                    id: "acct_plaid",
                    connection: "item_1",
                    institution: "Chase",
                    kind: "cash",
                    last4: "4242",
                    name: "Chase Checking",
                    status: "active",
                },
            ],
            grant: null,
            provider: "plaid",
            repair: false,
            userId: owner.userId,
        });

        const own = await localIdOf(owner.userId, "bank-account:plaid:acct_plaid");
        const row = await t.run((ctx) =>
            ctx.db
                .query("bankAccounts")
                .withIndex("by_provider_and_accountId", (q) => q.eq("provider", "plaid").eq("accountId", "acct_plaid"))
                .unique()
        );
        expect(row?.filesInto).toBe(own);
        await expect(t.run((ctx) => ctx.db.query("accounts").collect())).resolves.toHaveLength(2);
    });

    it("gives the second account of one link its own ledger account", async () => {
        const t = setup();
        const owner = await seedAuthUser(t);
        await seedLedger(t, owner.userId);
        const linked = (id: string): BankAccount => ({
            balance: null,
            balances: false,
            connection: "item_1",
            id,
            institution: "Chase",
            kind: "cash",
            last4: "4242",
            name: "checking",
            status: "active",
        });

        await t.mutation(internal.banking.saveAccounts, {
            accounts: [linked("acct_1"), linked("acct_2")],
            grant: null,
            provider: "plaid",
            repair: false,
            userId: owner.userId,
        });

        const rows = await t.run((ctx) =>
            ctx.db
                .query("bankAccounts")
                .withIndex("by_userId", (q) => q.eq("userId", owner.userId))
                .collect()
        );
        const filesInto = new Map(rows.map((row) => [row.accountId, row.filesInto]));
        expect(filesInto.get("acct_1")).toBe("checking");
        expect(filesInto.get("acct_2")).toBe(await localIdOf(owner.userId, "bank-account:plaid:acct_2"));
        await expect(t.run((ctx) => ctx.db.query("accounts").collect())).resolves.toHaveLength(2);
    });

    it("refuses to save accounts for a user whose deletion already finished", async () => {
        const t = setup();
        const owner = await seedAuthUser(t);
        await seedLedger(t, owner.userId);
        await deleteAuthUser(t, owner.userId);

        await expect(
            t.mutation(internal.banking.saveAccounts, {
                accounts: [linkedAccount()],
                grant: null,
                provider: "stripe",
                repair: false,
                userId: owner.userId,
            })
        ).resolves.toStrictEqual({ kind: "refused" });
        await expect(t.run((ctx) => ctx.db.query("bankAccounts").collect())).resolves.toHaveLength(0);
        await expect(t.run((ctx) => ctx.db.query("accounts").collect())).resolves.toHaveLength(1);
    });

    it("starts filing into a live account the user picks", async () => {
        const t = setup();
        const owner = await seedAuthUser(t);
        await seedLedger(t, owner.userId, {
            accounts: [
                accountRow(owner.userId, "checking"),
                accountRow(owner.userId, "savings", { name: "Savings", sortOrder: 1 }),
                { ...accountRow(owner.userId, "gone"), deletedAt: 1 },
            ],
        });
        await t.run((ctx) =>
            ctx.db.insert("accounts", {
                ...accountRow(`${owner.userId}:3f8b5c1e-6b0f-4e2a-9b31-0b3c8a7d4e21`, "work"),
                name: "Work",
            })
        );
        const id = await insertBank(t, owner.userId);

        await expect(
            authenticatedAs(t, owner).mutation(api.banking.setFilesInto, { accountId: "savings", id })
        ).resolves.toBeTruthy();
        await expect(authenticatedAs(t, owner).query(api.banking.overview, {})).resolves.toMatchObject({
            accounts: [{ filesInto: "savings" }],
        });

        await expect(
            authenticatedAs(t, owner).mutation(api.banking.setFilesInto, { accountId: "gone", id })
        ).resolves.toBeFalsy();
        await expect(
            authenticatedAs(t, owner).mutation(api.banking.setFilesInto, { accountId: "checking", id })
        ).resolves.toBeTruthy();
        await expect(
            authenticatedAs(t, owner).mutation(api.banking.setFilesInto, { accountId: "work", id })
        ).resolves.toBeFalsy();
        await expect(t.run((ctx) => ctx.db.get(id))).resolves.toMatchObject({ filesInto: "checking" });
    });

    it("relinks without duplicating entries and keeps the edits made between the two links", async () => {
        const t = setup();
        await seedLedger(t, "user-1");
        const id = await insertBank(t, "user-1");
        const lease = await claimLease(t, id);
        await file(t, id, lease, [bank(), bank({ id: "tx_2", description: "Lunch" })]);
        const localId = await localIdOf("user-1", "bank:stripe:tx_1");
        const first = await storedEntry(t, "user-1", localId);
        await t.run((ctx) =>
            ctx.db.patch(first?._id ?? fail("expected the first entry"), { amount: 7, updatedAt: 700 })
        );

        await t.mutation(internal.banking.removeAccount, { id });
        await expect(t.run((ctx) => ctx.db.query("bankEntries").collect())).resolves.toHaveLength(0);
        await expect(t.run((ctx) => ctx.db.query("transactions").collect())).resolves.toHaveLength(2);

        const again = await insertBank(t, "user-1");
        const relinkedLease = await claimLease(t, again);
        await file(t, again, relinkedLease, [bank(), bank({ id: "tx_2", description: "Lunch" })]);

        await expect(t.run((ctx) => ctx.db.query("transactions").collect())).resolves.toHaveLength(2);
        await expect(storedEntry(t, "user-1", localId)).resolves.toMatchObject({ amount: 7, updatedAt: 700 });
        await expect(t.run((ctx) => ctx.db.query("bankEntries").collect())).resolves.toHaveLength(2);
    });

    it("keeps a user's edit when a relink replays the report the row was filed from", async () => {
        const t = setup();
        await seedLedger(t, "user-1");
        const id = await insertBank(t, "user-1");
        const lease = await claimLease(t, id);
        await file(t, id, lease, [bank({ amountMinor: -1000 })]);
        const localId = await localIdOf("user-1", "bank:stripe:tx_1");
        const first = await storedEntry(t, "user-1", localId);
        await t.run((ctx) =>
            ctx.db.patch(first?._id ?? fail("expected the first entry"), {
                amount: 12,
                amountUsd: 12,
                updatedAt: 700,
            })
        );

        await t.mutation(internal.banking.removeAccount, { id });
        const again = await insertBank(t, "user-1");
        const relinkedLease = await claimLease(t, again);
        await file(t, again, relinkedLease, [bank({ amountMinor: -1000 })]);
        await expect(storedEntry(t, "user-1", localId)).resolves.toMatchObject({ amount: 12, amountUsd: 12 });

        await file(t, again, relinkedLease, [bank({ amountMinor: -1400 })]);
        await expect(storedEntry(t, "user-1", localId)).resolves.toMatchObject({ amount: 12, amountUsd: 12 });
    });
});

describe("bank unlink", () => {
    beforeEach(() => {
        vi.useFakeTimers({ now: NOW });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    const stubDisconnect = () => {
        const calls: BankAccountRef[] = [];
        const restore = overrideProvider("stripe", {
            disconnect: (ref: BankAccountRef) => {
                calls.push(ref);
                return Effect.void;
            },
        });
        return { calls, restore };
    };

    it("keeps a shared connection open until its last row unlinks", async () => {
        configureStripe();
        const t = setup();
        const owner = await seedProUser(t);
        const grant = await sealedGrant(t, "access_1");
        const first = await insertBank(t, owner.userId, {
            accountId: "acct_1",
            connection: "item_1",
            grant,
        });
        const second = await insertBank(t, owner.userId, {
            accountId: "acct_2",
            connection: "item_1",
            grant,
            name: "Checking",
        });
        const { calls, restore } = stubDisconnect();
        try {
            await expect(authenticatedAs(t, owner).action(api.banking.unlink, { id: first })).resolves.toBeTruthy();
            expect(calls).toStrictEqual([]);
            await expect(t.run((ctx) => ctx.db.get(first))).resolves.toBeNull();
            await expect(t.run((ctx) => ctx.db.get(second))).resolves.not.toBeNull();

            await expect(authenticatedAs(t, owner).action(api.banking.unlink, { id: second })).resolves.toBeTruthy();
            expect(calls).toStrictEqual([{ grant: "access_1", id: "acct_2" }]);
            await expect(t.run((ctx) => ctx.db.get(second))).resolves.toBeNull();
        } finally {
            restore();
        }
    });

    it("hands the provider the plaintext of a sealed grant", async () => {
        configureStripe();
        const t = setup();
        const owner = await seedProUser(t);
        await seedLedger(t, owner.userId);
        await t.run((ctx) =>
            ctx.db.insert("bankHolders", { holder: "cus_1", provider: "stripe", userId: owner.userId })
        );
        const account = linkedAccount({ connection: "item_1" });
        const restoreLink = overrideProvider("stripe", {
            finishLink: () => Effect.succeed({ accounts: [account], grant: "access_1" }),
        });
        try {
            await authenticatedAs(t, owner).action(api.banking.finishLink, {
                completion: null,
                provider: "stripe",
                repair: null,
                sessionId: "fcs_1",
            });
        } finally {
            restoreLink();
        }

        const row = await t.run((ctx) =>
            ctx.db
                .query("bankAccounts")
                .withIndex("by_provider_and_accountId", (q) => q.eq("provider", "stripe").eq("accountId", "acct_1"))
                .unique()
        );
        expect(row?.grant).not.toBe("access_1");

        const { calls, restore } = stubDisconnect();
        try {
            await expect(
                authenticatedAs(t, owner).action(api.banking.unlink, {
                    id: row?._id ?? fail("expected the link to insert the account"),
                })
            ).resolves.toBeTruthy();
        } finally {
            restore();
        }
        expect(calls).toStrictEqual([{ grant: "access_1", id: "acct_1" }]);
    });

    it("disconnects a shared connection once when the account is deleted", async () => {
        configureStripe();
        const calls: BankAccountRef[] = [];
        const forgotten: string[][] = [];
        const restore = overrideProvider("stripe", {
            disconnect: (ref: BankAccountRef) => {
                calls.push(ref);
                return Effect.void;
            },
            forgetUser: (_userId: string, holders: readonly string[]) => {
                forgotten.push([...holders]);
                return Effect.void;
            },
        });
        try {
            await runEdge(
                forgetBankUser(
                    "user-1",
                    [{ holder: "cus_1", provider: "stripe" }],
                    [
                        { accountId: "acct_1", connection: "item_1", grant: "access_1", provider: "stripe" },
                        { accountId: "acct_2", connection: "item_1", grant: "access_1", provider: "stripe" },
                    ]
                ).pipe(Effect.provide(outboundHttp))
            );
        } finally {
            restore();
        }

        expect(calls).toStrictEqual([{ grant: "access_1", id: "acct_1" }]);
        expect(forgotten).toStrictEqual([["cus_1"]]);
    });

    it("deletes the records in batches and leaves the filed entries alone", async () => {
        const t = setup();
        await seedLedger(t, "user-1");
        const id = await insertBank(t, "user-1");
        const lease = await claimLease(t, id);
        await file(t, id, lease, [bank()]);
        await t.run(async (ctx) => {
            for (let n = 0; n < PURGE_BATCH; n += 1) {
                await ctx.db.insert("bankEntries", {
                    amount: 1,
                    bankAccountId: id,
                    date: NOW,
                    key: `bank:stripe:extra_${n}`,
                    localId: `extra-${n}`,
                    note: "Extra",
                    origin: "filed",
                    status: "posted",
                    userId: "user-1",
                    written: { amount: 1, date: NOW, note: "Extra" },
                });
            }
        });

        await t.mutation(internal.banking.removeAccount, { id });
        await t.finishAllScheduledFunctions(vi.runAllTimers);

        await expect(t.run((ctx) => ctx.db.query("bankEntries").collect())).resolves.toHaveLength(0);
        await expect(t.run((ctx) => ctx.db.query("bankAccounts").collect())).resolves.toHaveLength(0);
        await expect(t.run((ctx) => ctx.db.query("transactions").collect())).resolves.toHaveLength(1);
    });

    it("purges the records but keeps the bank rows until their provider disconnects", async () => {
        const t = setup();
        const owner = await seedAuthUser(t);
        await seedLedger(t, owner.userId);
        const id = await insertBank(t, owner.userId);
        const lease = await claimLease(t, id);
        await file(t, id, lease, [bank()]);

        const { resumeSecret } = await authenticatedAs(t, owner).mutation(api.accountDeletion.prepare, {});
        await t.mutation(api.accountDeletion.recordAppleRevocation, { resumeSecret });
        for (let step = 0; step < 20; step += 1) {
            const status = await t.mutation(api.accountDeletion.advance, { resumeSecret });
            if (status.phase === "purged") {
                break;
            }
        }

        await expect(t.run((ctx) => ctx.db.query("bankEntries").collect())).resolves.toHaveLength(0);
        await expect(t.run((ctx) => ctx.db.query("bankAccounts").collect())).resolves.toHaveLength(1);
    });

    it("hands the plaintext grant to the provider and drops the bank rows with the billing erase", async () => {
        configurePlaid();
        const t = setup();
        const owner = await seedProUser(t);
        await seedLedger(t, owner.userId);
        await insertBank(t, owner.userId, {
            accountId: "acct_plaid",
            connection: "item_1",
            grant: await sealedGrant(t, "access_1"),
            provider: "plaid",
        });
        const calls: BankAccountRef[] = [];
        const restore = overrideProvider("plaid", {
            disconnect: (ref: BankAccountRef) => {
                calls.push(ref);
                return Effect.void;
            },
        });
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => Response.json({ deletion_errors: [] }))
        );
        try {
            const { resumeSecret } = await authenticatedAs(t, owner).mutation(api.accountDeletion.prepare, {});
            await t.mutation(api.accountDeletion.recordAppleRevocation, { resumeSecret });
            for (let step = 0; step < 20; step += 1) {
                const status = await t.mutation(api.accountDeletion.advance, { resumeSecret });
                if (status.phase === "purged") {
                    break;
                }
            }
            await expect(t.run((ctx) => ctx.db.query("bankAccounts").collect())).resolves.toHaveLength(1);

            await expect(t.action(api.accountDeletion.eraseBilling, { resumeSecret })).resolves.toMatchObject({
                phase: "billingErased",
            });
        } finally {
            restore();
        }

        expect(calls).toStrictEqual([{ grant: "access_1", id: "acct_plaid" }]);
        await expect(t.run((ctx) => ctx.db.query("bankAccounts").collect())).resolves.toHaveLength(0);
    });

    it("still finishes the erase when a stored grant cannot be opened", async () => {
        configurePlaid();
        const t = setup();
        const owner = await seedProUser(t);
        await seedLedger(t, owner.userId);
        await insertBank(t, owner.userId, {
            accountId: "acct_plaid",
            connection: "item_1",
            grant: "not-a-sealed-grant",
            provider: "plaid",
        });
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => Response.json({ deletion_errors: [] }))
        );

        const { resumeSecret } = await authenticatedAs(t, owner).mutation(api.accountDeletion.prepare, {});
        await t.mutation(api.accountDeletion.recordAppleRevocation, { resumeSecret });
        for (let step = 0; step < 20; step += 1) {
            const status = await t.mutation(api.accountDeletion.advance, { resumeSecret });
            if (status.phase === "purged") {
                break;
            }
        }

        await expect(t.action(api.accountDeletion.eraseBilling, { resumeSecret })).resolves.toMatchObject({
            phase: "billingErased",
        });
        await expect(t.run((ctx) => ctx.db.query("bankAccounts").collect())).resolves.toHaveLength(0);
    });

    it("gives the same provider transaction a different local id under another user", async () => {
        const t = setup();
        await seedLedger(t, "user-1");
        await seedLedger(t, "user-2");
        const first = await insertBank(t, "user-1");
        const second = await insertBank(t, "user-2");
        const firstLease = await claimLease(t, first);
        const secondLease = await claimLease(t, second);

        await file(t, first, firstLease, [bank()]);
        await file(t, second, secondLease, [bank()]);

        const rows = await t.run((ctx) => ctx.db.query("transactions").collect());
        expect(rows).toHaveLength(2);
        expect(rows[0]?.localId).not.toBe(rows[1]?.localId);
    });
});

describe("bank access", () => {
    beforeEach(() => {
        vi.useFakeTimers({ now: Date.UTC(2026, 10, 29) });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("allows a renewing Pro entitlement", async () => {
        configureStripe();
        const t = setup();
        const identity = await seedAuthUser(t);
        await syncEntitlement(t, identity.userId, new Date(Date.now() + 86_400_000).toISOString());

        await expect(t.query(internal.banking.accessFor, { userId: identity.userId })).resolves.toBe("allowed");
    });

    it("allows a lifetime Pro, whose entitlement never expires", async () => {
        configureStripe();
        const t = setup();
        const identity = await seedAuthUser(t);
        await syncEntitlement(t, identity.userId, null);

        await expect(t.query(internal.banking.accessFor, { userId: identity.userId })).resolves.toBe("allowed");
    });

    it("leaves a user without Pro on plan", async () => {
        configureStripe();
        const t = setup();
        const identity = await seedAuthUser(t);

        await expect(t.query(internal.banking.accessFor, { userId: identity.userId })).resolves.toBe("plan");
    });

    const syncHeld = async (t: TestClient, userId: string, entitlements: Record<string, string>) => {
        const held = Object.entries(entitlements).map(([entitlementId, productId]) => [
            entitlementId,
            { expires_date: null, product_identifier: productId, purchase_date: new Date().toISOString() },
        ]);
        await t.run((ctx) =>
            new RevenueCat(components.revenuecat).syncSubscriber(ctx, {
                appUserId: userId,
                subscriber: { entitlements: Object.fromEntries(held) },
            })
        );
    };
    const accessWith = async (entitlements: Record<string, string>) => {
        configureStripe();
        const t = setup();
        const identity = await seedAuthUser(t);
        await syncHeld(t, identity.userId, entitlements);
        return t.query(internal.banking.accessFor, { userId: identity.userId });
    };

    it("keeps bank sync on every Pro until RevenueCat grants banking", async () => {
        await expect(accessWith({ pro: "com.tryoutlayr.app.pro.v2.lifetime" })).resolves.toBe("allowed");
    });

    it("gives bank sync to banking and to Pro sold before the split, never to the new Pro alone", async () => {
        vi.stubEnv("BANKING_ENTITLEMENT", "true");
        await expect(accessWith({ pro: "com.tryoutlayr.app.pro.v2.lifetime" })).resolves.toBe("plan");
        await expect(accessWith({ pro: "rc_promo_pro_lifetime" })).resolves.toBe("plan");
        await expect(accessWith({ pro: "com.tryoutlayr.app.pro.lifetime" })).resolves.toBe("allowed");
        await expect(accessWith({ pro: "pro:annual" })).resolves.toBe("allowed");
        await expect(
            accessWith({
                banking: "com.tryoutlayr.app.banking.addon.annual",
                pro: "com.tryoutlayr.app.pro.v2.lifetime",
            })
        ).resolves.toBe("allowed");
    });

    it("reports unavailable when no provider is configured", async () => {
        vi.stubEnv("STRIPE_BANKING_WEBHOOK_SECRET", "");
        vi.stubEnv("STRIPE_SECRET_KEY", "");
        const t = setup();
        const identity = await seedAuthUser(t);

        await expect(t.query(internal.banking.accessFor, { userId: identity.userId })).resolves.toBe("unavailable");
    });
});

describe("lapsed bank sweep", () => {
    const sweepWith = async (revenuecat: Response) => {
        configureStripe();
        vi.stubEnv("REVENUECAT_SECRET_KEY", "sk_revenuecat_test");
        vi.stubEnv("BANKING_ENTITLEMENT", "true");
        const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
            const url = typeof input === "string" ? input : input.toString();
            return url.startsWith("https://api.revenuecat.com/")
                ? revenuecat.clone()
                : Response.json({ error: { message: "No such account" } }, { status: 404 });
        });
        vi.stubGlobal("fetch", fetchMock);
        const t = setup();
        const identity = await seedAuthUser(t);
        const id = await insertBank(t, identity.userId);
        await t.action(internal.banking.sweep, { cursor: null });
        return t.run((ctx) => ctx.db.get(id));
    };

    it("keeps a link when RevenueCat does not answer, since the mirror may predate banking", async () => {
        await expect(sweepWith(new Response(null, { status: 503 }))).resolves.not.toBeNull();
    });

    it("keeps a link RevenueCat now says includes bank sync", async () => {
        const subscriber = {
            entitlements: {
                banking: {
                    expires_date: null,
                    product_identifier: "price_legacy",
                    purchase_date: "2026-01-01T00:00:00Z",
                },
                pro: { expires_date: null, product_identifier: "price_legacy", purchase_date: "2026-01-01T00:00:00Z" },
            },
        };
        await expect(sweepWith(Response.json({ subscriber }))).resolves.not.toBeNull();
    });

    it("cuts a link once RevenueCat confirms Pro without bank sync", async () => {
        const subscriber = {
            entitlements: {
                pro: { expires_date: null, product_identifier: "price_v2", purchase_date: "2026-01-01T00:00:00Z" },
            },
        };
        await expect(sweepWith(Response.json({ subscriber }))).resolves.toMatchObject({
            lapsedAt: expect.any(Number),
            status: "disconnected",
        });
    });
});

describe("bank institutions", () => {
    const failingStripe = () =>
        overrideProvider("stripe", {
            institutions: () =>
                Effect.fail(
                    new BankingError({
                        operation: "institutions",
                        provider: "stripe",
                        reason: "transport",
                    })
                ),
        });

    const stubInstitutions = (rows: readonly Institution[]) =>
        overrideProvider("stripe", {
            institutions: () => Effect.succeed(rows),
        });

    it("retries a queued sync after the action fails instead of waiting for the next night", async () => {
        configureStripe();
        vi.useFakeTimers();
        const t = setup();
        workpoolTest.register(t, "bankSyncPool");
        let runs = 0;
        const restore = overrideProvider("stripe", {
            institutions: () => {
                runs += 1;
                return runs === 1
                    ? Effect.die(new Error("Function execution timed out"))
                    : Effect.succeed([{ catchAll: false, country: "US", id: "ins_1", logo: null, name: "First" }]);
            },
        });
        try {
            await t.mutation(internal.banking.queueInstitutionSync, {});
            await t.finishAllScheduledFunctions(vi.runAllTimers);
        } finally {
            restore();
            vi.useRealTimers();
        }

        expect(runs).toBe(2);
        await expect(t.run((ctx) => ctx.db.query("bankInstitutions").collect())).resolves.toMatchObject([
            { externalId: "ins_1", name: "First", retired: false },
        ]);
    });

    it("seeds the bank list on deploy only while a configured provider has never synced", async () => {
        configureStripe();
        vi.useFakeTimers();
        const t = setup();
        workpoolTest.register(t, "bankSyncPool");
        const original = bankingProviders.stripe;
        let runs = 0;
        bankingProviders.stripe = {
            connect: original.connect.pipe(
                Config.map((client) =>
                    client.pipe(
                        Option.map((value) => ({
                            ...value,
                            institutions: () => {
                                runs += 1;
                                return Effect.succeed([
                                    { catchAll: false, country: "US", id: "ins_1", logo: null, name: "First" },
                                ]);
                            },
                        }))
                    )
                )
            ),
        };
        try {
            await t.mutation(internal.banking.queueInstitutionSync, { onlyMissing: true });
            await t.finishAllScheduledFunctions(vi.runAllTimers);
            expect(runs).toBe(1);
            await expect(t.run((ctx) => ctx.db.query("bankInstitutionSyncs").collect())).resolves.toHaveLength(1);

            await t.mutation(internal.banking.queueInstitutionSync, { onlyMissing: true });
            await t.finishAllScheduledFunctions(vi.runAllTimers);
            expect(runs).toBe(1);

            await t.mutation(internal.banking.queueInstitutionSync, {});
            await t.finishAllScheduledFunctions(vi.runAllTimers);
            expect(runs).toBe(2);
        } finally {
            bankingProviders.stripe = original;
            vi.useRealTimers();
        }
    });

    it("retires nothing when the provider's institution list fails", async () => {
        configureStripe();
        const t = setup();
        const stale = await t.run((ctx) =>
            ctx.db.insert("bankInstitutions", institutionRow({ externalId: "ins_gone", name: "Gone", popularity: 4 }))
        );
        const restore = failingStripe();
        try {
            await expect(t.action(internal.banking.syncInstitutions, {})).resolves.toBeNull();
        } finally {
            restore();
        }

        await expect(t.run((ctx) => ctx.db.get(stale))).resolves.toMatchObject({ popularity: 4, retired: false });
    });

    it("retires missing banks, revives a returning one, and keeps a row's popularity", async () => {
        configureStripe();
        const t = setup();
        const [gone, back, used] = await t.run((ctx) =>
            Promise.all([
                ctx.db.insert(
                    "bankInstitutions",
                    institutionRow({ externalId: "ins_gone", name: "Gone", popularity: 4 })
                ),
                ctx.db.insert(
                    "bankInstitutions",
                    institutionRow({
                        country: "CA",
                        externalId: "CA",
                        name: "Canadian banks (old)",
                        popularity: 7,
                        retired: true,
                        seenAt: 1,
                    })
                ),
                ctx.db.insert(
                    "bankInstitutions",
                    institutionRow({ country: "US", externalId: "US", name: "US banks", popularity: 9, seenAt: 1 })
                ),
            ])
        );

        await expect(t.action(internal.banking.syncInstitutions, {})).resolves.toBeNull();

        await expect(t.run((ctx) => ctx.db.get(gone))).resolves.toMatchObject({ retired: true });
        await expect(t.run((ctx) => ctx.db.get(back))).resolves.toMatchObject({
            name: "Canadian banks",
            popularity: 7,
            retired: false,
        });
        await expect(t.run((ctx) => ctx.db.get(used))).resolves.toMatchObject({ popularity: 9 });
        await expect(t.run((ctx) => ctx.db.query("bankInstitutions").collect())).resolves.toHaveLength(3);
    });

    it("leaves a newer run's row alone when an older run saves and retires after it", async () => {
        const t = setup();
        await t.mutation(internal.banking.saveInstitutions, {
            institutions: [{ catchAll: false, country: "US", id: "ins_1", logo: "new.png", name: "New Name" }],
            provider: "stripe",
            seenAt: 200,
        });
        await t.mutation(internal.banking.saveInstitutions, {
            institutions: [{ catchAll: false, country: "US", id: "ins_1", logo: "old.png", name: "Old Name" }],
            provider: "stripe",
            seenAt: 100,
        });
        await expect(
            t.mutation(internal.banking.retireInstitutions, { cursor: null, provider: "stripe", seenAt: 100 })
        ).resolves.toBeNull();

        const rows = await t.run((ctx) => ctx.db.query("bankInstitutions").collect());
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ logo: "new.png", name: "New Name", retired: false, seenAt: 200 });
    });

    it("keeps a row a newer run retired when an older run still lists it", async () => {
        const t = setup();
        const gone = { catchAll: false, country: "US", id: "ins_gone", logo: null, name: "Gone Bank" };
        await t.mutation(internal.banking.beginInstitutionSync, { provider: "stripe", seenAt: 50 });
        await t.mutation(internal.banking.saveInstitutions, { institutions: [gone], provider: "stripe", seenAt: 50 });
        await t.mutation(internal.banking.beginInstitutionSync, { provider: "stripe", seenAt: 200 });
        await t.mutation(internal.banking.retireInstitutions, { cursor: null, provider: "stripe", seenAt: 200 });
        await expect(
            t.mutation(internal.banking.saveInstitutions, { institutions: [gone], provider: "stripe", seenAt: 100 })
        ).resolves.toBeFalsy();

        const rows = await t.run((ctx) => ctx.db.query("bankInstitutions").collect());
        expect(rows).toMatchObject([{ retired: true }]);
    });

    it("writes nothing for an older run that saves and retires after a newer run began", async () => {
        const t = setup();
        await t.run((ctx) =>
            ctx.db.insert("bankInstitutions", institutionRow({ externalId: "ins_stale", name: "Stale", seenAt: 50 }))
        );
        const newer = { catchAll: false, country: "US", id: "ins_new", logo: null, name: "New Bank" };
        const older = { catchAll: false, country: "US", id: "ins_old", logo: null, name: "Old Bank" };
        await t.mutation(internal.banking.beginInstitutionSync, { provider: "stripe", seenAt: 100 });
        await t.mutation(internal.banking.beginInstitutionSync, { provider: "stripe", seenAt: 200 });
        await t.mutation(internal.banking.saveInstitutions, { institutions: [newer], provider: "stripe", seenAt: 200 });

        await expect(
            t.mutation(internal.banking.saveInstitutions, { institutions: [older], provider: "stripe", seenAt: 100 })
        ).resolves.toBeFalsy();
        await expect(
            t.mutation(internal.banking.retireInstitutions, { cursor: null, provider: "stripe", seenAt: 100 })
        ).resolves.toBeNull();

        const rows = await t.run((ctx) => ctx.db.query("bankInstitutions").collect());
        expect(rows).toHaveLength(2);
        expect(rows.find((row) => row.externalId === "ins_old")).toBeUndefined();
        expect(rows.find((row) => row.externalId === "ins_new")).toMatchObject({ retired: false });
        expect(rows.find((row) => row.externalId === "ins_stale")).toMatchObject({ retired: false });
    });

    it("syncs one provider id in two countries into two rows and retires only the dropped country", async () => {
        configureStripe();
        const t = setup();
        vi.useFakeTimers({ now: NOW });
        try {
            const restoreBoth = stubInstitutions([
                { catchAll: false, country: "CA", id: "ins_shared", logo: null, name: "Shared Bank" },
                { catchAll: false, country: "US", id: "ins_shared", logo: null, name: "Shared Bank" },
            ]);
            try {
                await expect(t.action(internal.banking.syncInstitutions, {})).resolves.toBeNull();
            } finally {
                restoreBoth();
            }

            vi.setSystemTime(NOW + 1000);
            const restoreUs = stubInstitutions([
                { catchAll: false, country: "US", id: "ins_shared", logo: null, name: "Shared Bank" },
            ]);
            try {
                await expect(t.action(internal.banking.syncInstitutions, {})).resolves.toBeNull();
            } finally {
                restoreUs();
            }
        } finally {
            vi.useRealTimers();
        }

        const rows = await t.run((ctx) => ctx.db.query("bankInstitutions").collect());
        expect(rows).toHaveLength(2);
        expect(rows.find((row) => row.country === "CA")).toMatchObject({ retired: true });
        expect(rows.find((row) => row.country === "US")).toMatchObject({ retired: false });
    });

    it("keeps a region's bank that the global search would cut off", async () => {
        const t = setup();
        const identity = await seedAuthUser(t);
        await t.run(async (ctx) => {
            for (let index = 0; index < 51; index += 1) {
                await ctx.db.insert(
                    "bankInstitutions",
                    institutionRow({ country: "CA", externalId: `ins_ca_${index}`, name: "Zeta" })
                );
            }
            await ctx.db.insert(
                "bankInstitutions",
                institutionRow({ country: "US", externalId: "ins_us", name: "Zeta Local" })
            );
        });

        const rows = await authenticatedAs(t, identity).query(api.banking.searchInstitutions, {
            q: "zeta",
            region: "US",
        });

        expect(rows).toHaveLength(51);
        expect(rows[0]).toMatchObject({ country: "US", name: "Zeta Local" });
    });

    it("serves only the providers a build names, defaulting to Stripe", async () => {
        const t = setup();
        const identity = await seedAuthUser(t);
        await t.run(async (ctx) => {
            await ctx.db.insert(
                "bankInstitutions",
                institutionRow({ externalId: "ins_stripe", name: "Zeta Stripe", provider: "stripe" })
            );
            await ctx.db.insert(
                "bankInstitutions",
                institutionRow({ externalId: "ins_plaid", name: "Zeta Plaid", provider: "plaid" })
            );
        });

        const shipped = await authenticatedAs(t, identity).query(api.banking.searchInstitutions, {
            q: "zeta",
            region: null,
        });
        expect(shipped).toMatchObject([{ name: "Zeta Stripe", provider: "stripe" }]);

        const both = await authenticatedAs(t, identity).query(api.banking.searchInstitutions, {
            providers: ["stripe", "plaid"],
            q: "zeta",
            region: null,
        });
        expect(both).toHaveLength(2);
    });

    it("keeps a Stripe match visible when Plaid fills the page", async () => {
        const t = setup();
        const identity = await seedAuthUser(t);
        await t.run(async (ctx) => {
            for (let index = 0; index < 120; index += 1) {
                await ctx.db.insert(
                    "bankInstitutions",
                    institutionRow({ externalId: `ins_plaid_${index}`, name: "Zeta Plaid", provider: "plaid" })
                );
            }
            await ctx.db.insert(
                "bankInstitutions",
                institutionRow({ externalId: "ins_stripe", name: "Zeta Stripe", provider: "stripe" })
            );
        });

        const rows = await authenticatedAs(t, identity).query(api.banking.searchInstitutions, {
            providers: ["stripe", "plaid"],
            q: "zeta",
            region: null,
        });

        expect(rows).toContainEqual(expect.objectContaining({ name: "Zeta Stripe", provider: "stripe" }));
    });

    it("refuses to start a link on a retired institution", async () => {
        vi.useFakeTimers({ now: Date.UTC(2026, 10, 29) });
        try {
            configureStripe();
            const t = setup();
            const identity = await seedProUser(t);
            const id = await t.run((ctx) => ctx.db.insert("bankInstitutions", institutionRow({ retired: true })));

            await expect(
                authenticatedAs(t, identity).action(api.banking.startLink, { institution: id, repair: null })
            ).resolves.toStrictEqual({ kind: "retired" });
        } finally {
            vi.useRealTimers();
        }
    });
});

describe("bank link", () => {
    beforeEach(() => {
        vi.useFakeTimers({ now: Date.UTC(2026, 10, 29) });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    const stubLink = (accounts: readonly BankAccount[], grant: string | null = null, sessionId = "fcs_1") =>
        overrideProvider("stripe", {
            finishLink: () => Effect.succeed({ accounts, grant }),
            startLink: () => Effect.succeed({ clientSecret: "secret", id: sessionId, kind: "sdk" as const }),
        });

    it("reports only the accounts a link inserted, so relinking the same one adds none", async () => {
        configureStripe();
        const t = setup();
        const owner = await seedProUser(t);
        await seedLedger(t, owner.userId);
        await t.run((ctx) =>
            ctx.db.insert("bankHolders", { holder: "cus_1", provider: "stripe", userId: owner.userId })
        );
        const account = linkedAccount();
        const restore = stubLink([account]);
        try {
            const linked = await authenticatedAs(t, owner).action(api.banking.finishLink, {
                completion: null,
                provider: "stripe",
                repair: null,
                sessionId: "fcs_1",
            });
            const row = await t.run((ctx) =>
                ctx.db
                    .query("bankAccounts")
                    .withIndex("by_provider_and_accountId", (q) => q.eq("provider", "stripe").eq("accountId", "acct_1"))
                    .unique()
            );
            expect(linked).toStrictEqual({ added: [row?._id], kind: "linked", repaired: true });

            const again = await authenticatedAs(t, owner).action(api.banking.finishLink, {
                completion: null,
                provider: "stripe",
                repair: null,
                sessionId: "fcs_1",
            });
            expect(again).toStrictEqual({ added: [], kind: "linked", repaired: true });
        } finally {
            restore();
        }
    });

    it("releases a new item when the save refuses because deletion began", async () => {
        configureStripe();
        const t = setup();
        const owner = await seedProUser(t);
        await seedLedger(t, owner.userId);
        await t.run((ctx) =>
            ctx.db.insert("bankHolders", { holder: "cus_1", provider: "stripe", userId: owner.userId })
        );
        const account = linkedAccount({ connection: "item_1" });
        const calls: BankAccountRef[] = [];
        const restore = overrideProvider("stripe", {
            disconnect: (ref: BankAccountRef) => {
                calls.push(ref);
                return Effect.void;
            },
            // Deletion starts after finishLink has admitted the holder, so only the save can refuse.
            finishLink: () =>
                Effect.promise(async () => {
                    await t.run((ctx) =>
                        ctx.db.insert(
                            "accountDeletionJobs",
                            accountDeletionJob(owner.userId, { expiresAt: NOW + 60_000 })
                        )
                    );
                    return { accounts: [account], grant: "access_1" };
                }),
        });
        try {
            await expect(
                authenticatedAs(t, owner).action(api.banking.finishLink, {
                    completion: null,
                    provider: "stripe",
                    repair: null,
                    sessionId: "fcs_1",
                })
            ).resolves.toStrictEqual({ kind: "failed" });
        } finally {
            restore();
        }

        expect(calls).toStrictEqual([{ grant: "access_1", id: "acct_1" }]);
        await expect(
            t.run((ctx) =>
                ctx.db
                    .query("bankAccounts")
                    .withIndex("by_provider_and_accountId", (q) => q.eq("provider", "stripe").eq("accountId", "acct_1"))
                    .unique()
            )
        ).resolves.toBeNull();
    });

    it("stores the connection and grant a link returns, and refreshes the grant on a repair", async () => {
        configureStripe();
        const t = setup();
        const owner = await seedProUser(t);
        await seedLedger(t, owner.userId);
        await t.run((ctx) =>
            ctx.db.insert("bankHolders", { holder: "cus_1", provider: "stripe", userId: owner.userId })
        );
        const institution = await t.run((ctx) => ctx.db.insert("bankInstitutions", institutionRow()));
        const account = linkedAccount({ connection: "item_1" });
        const restoreFirst = stubLink([account], "access_1");
        try {
            await authenticatedAs(t, owner).action(api.banking.finishLink, {
                completion: null,
                provider: "stripe",
                repair: null,
                sessionId: "fcs_1",
            });
        } finally {
            restoreFirst();
        }
        const row = await t.run((ctx) =>
            ctx.db
                .query("bankAccounts")
                .withIndex("by_provider_and_accountId", (q) => q.eq("provider", "stripe").eq("accountId", "acct_1"))
                .unique()
        );
        expect(row).toMatchObject({ connection: "item_1" });
        expect(row?.grant).not.toBe("access_1");
        expect(row?.grant).toBeTypeOf("string");

        const repair = row?._id ?? fail("expected the link to insert the account");
        const restoreRepair = stubLink([account], "access_2", "fcs_2");
        try {
            await authenticatedAs(t, owner).action(api.banking.startLink, { institution, repair });
            await authenticatedAs(t, owner).action(api.banking.finishLink, {
                completion: null,
                provider: "stripe",
                repair,
                sessionId: "fcs_2",
            });
        } finally {
            restoreRepair();
        }

        await expect(t.run((ctx) => ctx.db.get(repair))).resolves.toMatchObject({ connection: "item_1" });
        const repaired = await t.run((ctx) => ctx.db.get(repair));
        expect(repaired?.grant).not.toBe("access_2");
        expect(repaired?.grant).toBeTypeOf("string");
    });

    it("does not bring back a sibling the user unlinked when repairing the Item", async () => {
        configureStripe();
        const t = setup();
        const owner = await seedProUser(t);
        await seedLedger(t, owner.userId);
        await t.run((ctx) =>
            ctx.db.insert("bankHolders", { holder: "cus_1", provider: "stripe", userId: owner.userId })
        );
        const institution = await t.run((ctx) => ctx.db.insert("bankInstitutions", institutionRow()));
        const onItem = (id: string): BankAccount => ({
            balance: null,
            balances: false,
            connection: "item_1",
            id,
            institution: "Chase",
            kind: "cash",
            last4: null,
            name: id,
            status: "active",
        });
        const rowOf = (accountId: string) =>
            t.run((ctx) =>
                ctx.db
                    .query("bankAccounts")
                    .withIndex("by_provider_and_accountId", (q) =>
                        q.eq("provider", "stripe").eq("accountId", accountId)
                    )
                    .unique()
            );
        const linked = stubLink([onItem("acct_1"), onItem("acct_2")]);
        try {
            await authenticatedAs(t, owner).action(api.banking.finishLink, {
                completion: null,
                provider: "stripe",
                repair: null,
                sessionId: "fcs_1",
            });
        } finally {
            linked();
        }
        const keep = await rowOf("acct_1");
        const unlinked = await rowOf("acct_2");
        if (keep === null || unlinked === null) {
            throw new Error("expected the link to insert both accounts");
        }
        await t.mutation(internal.banking.detachAccount, { id: unlinked._id });

        const repair = stubLink([onItem("acct_1"), onItem("acct_2")], "access_2", "fcs_2");
        try {
            await authenticatedAs(t, owner).action(api.banking.startLink, { institution, repair: keep._id });
            await authenticatedAs(t, owner).action(api.banking.finishLink, {
                completion: null,
                provider: "stripe",
                repair: keep._id,
                sessionId: "fcs_2",
            });
        } finally {
            repair();
        }

        await expect(rowOf("acct_1")).resolves.toMatchObject({ status: "active" });
        await expect(rowOf("acct_2")).resolves.toBeNull();
    });

    it("counts the link's prefetch as today's balance ask and rechecks it once", async () => {
        configureStripe();
        const t = setup();
        const owner = await seedProUser(t);
        await seedLedger(t, owner.userId);
        await t.run((ctx) =>
            ctx.db.insert("bankHolders", { holder: "cus_1", provider: "stripe", userId: owner.userId })
        );
        const restore = stubLink([
            {
                balance: { asOf: 1, currency: "USD", currentMinor: 500 },
                balances: true,
                id: "acct_1",
                connection: "acct_1",
                institution: "Chase",
                kind: "cash",
                last4: "1111",
                name: "Checking",
                status: "active",
            },
        ]);
        try {
            await authenticatedAs(t, owner).action(api.banking.finishLink, {
                completion: null,
                provider: "stripe",
                repair: null,
                sessionId: "fcs_1",
            });
            const row = await t.run((ctx) =>
                ctx.db
                    .query("bankAccounts")
                    .withIndex("by_provider_and_accountId", (q) => q.eq("provider", "stripe").eq("accountId", "acct_1"))
                    .unique()
            );
            expect(row).toMatchObject({
                balance: { asOf: 1, currency: "USD", currentMinor: 500 },
                balanceRequestedAt: row?.linkedAt,
                balances: true,
            });
            await expect(authenticatedAs(t, owner).mutation(api.banking.refreshBalances, {})).resolves.toBe(0);
            const scheduled = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
            expect(
                scheduled
                    .filter(({ name }) => name === "banking:refreshAccount")
                    .map(({ scheduledTime }) => scheduledTime)
            ).toStrictEqual([(row?.linkedAt ?? 0) + 5 * 60 * 1000]);
        } finally {
            restore();
        }
    });

    it("reports a repair the link left in relink, so the app does not call it fixed", async () => {
        configureStripe();
        const t = setup();
        const owner = await seedProUser(t);
        await seedLedger(t, owner.userId);
        await t.run((ctx) =>
            ctx.db.insert("bankHolders", { holder: "cus_1", provider: "stripe", userId: owner.userId })
        );
        const repair = await insertBank(t, owner.userId, { status: "relink" });
        const institution = await t.run((ctx) => ctx.db.insert("bankInstitutions", institutionRow()));
        const restore = stubLink([
            linkedAccount({ connection: "acct_2", id: "acct_2", kind: "cash", last4: "1111", name: "Checking" }),
        ]);
        try {
            await authenticatedAs(t, owner).action(api.banking.startLink, { institution, repair });
            const linked = await authenticatedAs(t, owner).action(api.banking.finishLink, {
                completion: null,
                provider: "stripe",
                repair,
                sessionId: "fcs_1",
            });
            expect(linked).toMatchObject({ kind: "linked", repaired: false });
        } finally {
            restore();
        }
    });

    it("reports a repair the link reactivated", async () => {
        configureStripe();
        const t = setup();
        const owner = await seedProUser(t);
        await seedLedger(t, owner.userId);
        await t.run((ctx) =>
            ctx.db.insert("bankHolders", { holder: "cus_1", provider: "stripe", userId: owner.userId })
        );
        const repair = await insertBank(t, owner.userId, { status: "relink" });
        const institution = await t.run((ctx) => ctx.db.insert("bankInstitutions", institutionRow()));
        const restore = stubLink([linkedAccount()]);
        try {
            await authenticatedAs(t, owner).action(api.banking.startLink, { institution, repair });
            const linked = await authenticatedAs(t, owner).action(api.banking.finishLink, {
                completion: null,
                provider: "stripe",
                repair,
                sessionId: "fcs_1",
            });
            expect(linked).toMatchObject({ kind: "linked", repaired: true });
            await expect(t.run((ctx) => ctx.db.get(repair))).resolves.toMatchObject({ status: "active" });
        } finally {
            restore();
        }
    });

    it("judges a reconnect by its start when a webhook reactivates the account first", async () => {
        configureStripe();
        const t = setup();
        const owner = await seedProUser(t);
        await seedLedger(t, owner.userId);
        await t.run((ctx) =>
            ctx.db.insert("bankHolders", { holder: "cus_1", provider: "stripe", userId: owner.userId })
        );
        const repair = await insertBank(t, owner.userId, { status: "relink" });
        const institution = await t.run((ctx) => ctx.db.insert("bankInstitutions", institutionRow()));
        const restore = stubLink([linkedAccount()]);
        try {
            await authenticatedAs(t, owner).action(api.banking.startLink, { institution, repair });
            await t.mutation(internal.banking.saveAccountState, {
                accountId: "acct_1",
                balance: null,
                balances: false,
                id: repair,
                linkSeq: 0,
                status: "active",
            });
            const linked = await authenticatedAs(t, owner).action(api.banking.finishLink, {
                completion: null,
                provider: "stripe",
                repair,
                sessionId: "fcs_1",
            });
            expect(linked).toMatchObject({ kind: "linked", repaired: true });
        } finally {
            restore();
        }
    });

    it("reports a repair on an active account as fixed once the relink grants balances", async () => {
        configureStripe();
        const t = setup();
        const owner = await seedProUser(t);
        await seedLedger(t, owner.userId);
        await t.run((ctx) =>
            ctx.db.insert("bankHolders", { holder: "cus_1", provider: "stripe", userId: owner.userId })
        );
        const repair = await insertBank(t, owner.userId, { balances: false });
        const institution = await t.run((ctx) => ctx.db.insert("bankInstitutions", institutionRow()));
        const restore = stubLink([linkedAccount({ balances: true })]);
        try {
            await authenticatedAs(t, owner).action(api.banking.startLink, { institution, repair });
            const linked = await authenticatedAs(t, owner).action(api.banking.finishLink, {
                completion: null,
                provider: "stripe",
                repair,
                sessionId: "fcs_1",
            });
            expect(linked).toMatchObject({ kind: "linked", repaired: true });
        } finally {
            restore();
        }
    });

    it("reports a repair on an active account the relink left without balances as not fixed", async () => {
        configureStripe();
        const t = setup();
        const owner = await seedProUser(t);
        await seedLedger(t, owner.userId);
        await t.run((ctx) =>
            ctx.db.insert("bankHolders", { holder: "cus_1", provider: "stripe", userId: owner.userId })
        );
        const repair = await insertBank(t, owner.userId, { balances: false });
        const institution = await t.run((ctx) => ctx.db.insert("bankInstitutions", institutionRow()));
        const restore = stubLink([linkedAccount()]);
        try {
            await authenticatedAs(t, owner).action(api.banking.startLink, { institution, repair });
            const linked = await authenticatedAs(t, owner).action(api.banking.finishLink, {
                completion: null,
                provider: "stripe",
                repair,
                sessionId: "fcs_1",
            });
            expect(linked).toMatchObject({ kind: "linked", repaired: false });
        } finally {
            restore();
        }
    });

    it("does not lend a link's intent to another account", async () => {
        configureStripe();
        const t = setup();
        const owner = await seedProUser(t);
        await seedLedger(t, owner.userId);
        await t.run((ctx) =>
            ctx.db.insert("bankHolders", { holder: "cus_1", provider: "stripe", userId: owner.userId })
        );
        const repair = await insertBank(t, owner.userId, { status: "relink" });
        const other = await insertBank(t, owner.userId, {
            accountId: "acct_2",
            balances: false,
            name: "Savings",
            status: "active",
        });
        const institution = await t.run((ctx) => ctx.db.insert("bankInstitutions", institutionRow()));
        const restore = stubLink([
            linkedAccount({ connection: "acct_2", id: "acct_2", kind: "cash", last4: "2222", name: "Savings" }),
        ]);
        try {
            await authenticatedAs(t, owner).action(api.banking.startLink, { institution, repair });
            const linked = await authenticatedAs(t, owner).action(api.banking.finishLink, {
                completion: null,
                provider: "stripe",
                repair: other,
                sessionId: "fcs_1",
            });
            expect(linked).toMatchObject({ kind: "linked", repaired: false });
        } finally {
            restore();
        }
    });

    it("does not lend a link's intent to another session", async () => {
        configureStripe();
        const t = setup();
        const owner = await seedProUser(t);
        await seedLedger(t, owner.userId);
        await t.run((ctx) =>
            ctx.db.insert("bankHolders", { holder: "cus_1", provider: "stripe", userId: owner.userId })
        );
        const repair = await insertBank(t, owner.userId, { status: "relink" });
        const institution = await t.run((ctx) => ctx.db.insert("bankInstitutions", institutionRow()));
        const restore = stubLink([linkedAccount()]);
        try {
            await authenticatedAs(t, owner).action(api.banking.startLink, { institution, repair });
            const linked = await authenticatedAs(t, owner).action(api.banking.finishLink, {
                completion: null,
                provider: "stripe",
                repair,
                sessionId: "fcs_2",
            });
            expect(linked).toMatchObject({ kind: "linked", repaired: false });
        } finally {
            restore();
        }
    });

    it("reports an expired repair as fixed without waiting on balances", async () => {
        configureStripe();
        const t = setup();
        const owner = await seedProUser(t);
        await seedLedger(t, owner.userId);
        await t.run((ctx) =>
            ctx.db.insert("bankHolders", { holder: "cus_1", provider: "stripe", userId: owner.userId })
        );
        const repair = await insertBank(t, owner.userId, { balances: true, status: "relink" });
        const institution = await t.run((ctx) => ctx.db.insert("bankInstitutions", institutionRow()));
        const restore = stubLink([linkedAccount()]);
        try {
            await authenticatedAs(t, owner).action(api.banking.startLink, { institution, repair });
            const linked = await authenticatedAs(t, owner).action(api.banking.finishLink, {
                completion: null,
                provider: "stripe",
                repair,
                sessionId: "fcs_1",
            });
            expect(linked).toMatchObject({ kind: "linked", repaired: true });
        } finally {
            restore();
        }
    });

    it("refuses to repair an account that belongs to another user", async () => {
        const fetchMock = vi.fn(() => Promise.reject(new Error("unexpected provider call")));
        vi.stubGlobal("fetch", fetchMock);
        configureStripe();
        const t = setup();
        const owner = await seedProUser(t);
        const other = await seedAuthUser(t);
        const institution = await t.run((ctx) => ctx.db.insert("bankInstitutions", institutionRow()));
        const foreign = await insertBank(t, other.userId);

        await expect(
            authenticatedAs(t, owner).action(api.banking.startLink, { institution, repair: foreign })
        ).resolves.toStrictEqual({ kind: "failed" });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("refuses to repair another provider's account from the picked institution", async () => {
        configureStripe();
        const t = setup();
        const owner = await seedProUser(t);
        await seedLedger(t, owner.userId);
        await t.run((ctx) =>
            ctx.db.insert("bankHolders", { holder: "cus_1", provider: "stripe", userId: owner.userId })
        );
        const plaid = await insertBank(t, owner.userId, { connection: "item_1", provider: "plaid" });
        const institution = await t.run((ctx) => ctx.db.insert("bankInstitutions", institutionRow()));
        const restore = stubLink([
            linkedAccount({ connection: "item_1", id: "acct_2", kind: "cash", last4: "1111", name: "Checking" }),
        ]);
        try {
            await expect(
                authenticatedAs(t, owner).action(api.banking.startLink, { institution, repair: plaid })
            ).resolves.toStrictEqual({ kind: "failed" });
        } finally {
            restore();
        }
        await expect(t.run((ctx) => ctx.db.query("bankAccounts").collect())).resolves.toHaveLength(1);
    });

    it("refuses to finish a repair whose account no longer exists", async () => {
        const fetchMock = vi.fn(() => Promise.reject(new Error("unexpected provider call")));
        vi.stubGlobal("fetch", fetchMock);
        configureStripe();
        const t = setup();
        const owner = await seedProUser(t);
        await seedLedger(t, owner.userId);
        await t.run((ctx) =>
            ctx.db.insert("bankHolders", { holder: "cus_1", provider: "stripe", userId: owner.userId })
        );
        const gone = await insertBank(t, owner.userId);
        await t.mutation(internal.banking.removeAccount, { id: gone });

        await expect(
            authenticatedAs(t, owner).action(api.banking.finishLink, {
                completion: null,
                provider: "stripe",
                repair: gone,
                sessionId: "fcs_1",
            })
        ).resolves.toStrictEqual({ kind: "failed" });
        expect(fetchMock).not.toHaveBeenCalled();
        await expect(t.run((ctx) => ctx.db.query("bankAccounts").collect())).resolves.toStrictEqual([]);
    });

    it("never saves a fresh feed when finishLink gets a repair of another provider", async () => {
        configureStripe();
        const t = setup();
        const owner = await seedProUser(t);
        await seedLedger(t, owner.userId);
        await t.run((ctx) =>
            ctx.db.insert("bankHolders", { holder: "cus_1", provider: "stripe", userId: owner.userId })
        );
        const plaid = await insertBank(t, owner.userId, { connection: "item_1", provider: "plaid" });
        const restore = stubLink([
            linkedAccount({ connection: "item_1", id: "acct_2", kind: "cash", last4: "1111", name: "Checking" }),
        ]);
        try {
            await expect(
                authenticatedAs(t, owner).action(api.banking.finishLink, {
                    completion: null,
                    provider: "stripe",
                    repair: plaid,
                    sessionId: "fcs_1",
                })
            ).resolves.toStrictEqual({ kind: "failed" });
        } finally {
            restore();
        }
        const rows = await t.run((ctx) => ctx.db.query("bankAccounts").collect());
        expect(rows.map(({ provider }) => provider)).toStrictEqual(["plaid"]);
    });
});

describe("bank account cursor", () => {
    it("advances only from the cursor the caller read", async () => {
        const t = setup();
        const id = await insertBank(t, "user-1");
        const lease = await claimLease(t, id);

        await expect(
            t.mutation(internal.banking.advanceCursor, {
                from: null,
                historyComplete: true,
                id,
                lease,
                refreshedAt: NOW,
                to: "c1",
            })
        ).resolves.toBeTruthy();
        const advanced = await t.run((ctx) => ctx.db.get(id));
        expect(advanced).toMatchObject({ cursor: "c1", transactionsAsOf: NOW });
        expect(advanced?.pulledAt).toBeTypeOf("number");

        await expect(
            t.mutation(internal.banking.advanceCursor, {
                from: null,
                historyComplete: true,
                id,
                lease,
                refreshedAt: NOW,
                to: "c2",
            })
        ).resolves.toBeFalsy();
        await expect(t.run((ctx) => ctx.db.get(id))).resolves.toMatchObject({ cursor: "c1" });
    });
});

describe("bank pull lease", () => {
    it("gives a second pull one more run instead of letting both interleave", async () => {
        const t = setup();
        const id = await insertBank(t, "user-1");
        const lease = await claimLease(t, id);

        await expect(t.mutation(internal.banking.claimPull, { id })).resolves.toBeNull();
        await expect(
            t.mutation(internal.banking.advanceCursor, {
                from: null,
                historyComplete: true,
                id,
                lease,
                refreshedAt: NOW,
                to: "c1",
            })
        ).resolves.toBeTruthy();

        const scheduled = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
        expect(scheduled.filter(({ name }) => name === "banking:pull")).toHaveLength(1);
        await expect(t.run((ctx) => ctx.db.get(id))).resolves.toMatchObject({ cursor: "c1" });
    });
});

describe("bank events", () => {
    it("ignores an event for an account this deployment never linked", async () => {
        const t = setup();

        await expect(
            t.mutation(internal.banking.onEvent, {
                accountId: "acct_unknown",
                kind: "transactions",
                provider: "stripe",
            })
        ).resolves.toBeNull();
        await expect(t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect())).resolves.toStrictEqual([]);
    });

    it("schedules the same work for every row of an event's connection", async () => {
        const t = setup();
        await insertBank(t, "user-1", { accountId: "acct_1", connection: "item_1" });
        await insertBank(t, "user-1", { accountId: "acct_2", connection: "item_1" });
        await insertBank(t, "user-1", { accountId: "acct_3", connection: "item_2" });

        await expect(
            t.mutation(internal.banking.onEvent, {
                connection: "item_1",
                kind: "transactions",
                provider: "stripe",
            })
        ).resolves.toBeNull();
        const scheduled = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());

        expect(scheduled.filter(({ name }) => name === "banking:pull")).toHaveLength(2);
    });
});

describe("nextBalance", () => {
    const older = { asOf: 1000, currency: "USD", currentMinor: 100 };
    const newer = { asOf: 2000, currency: "USD", currentMinor: 200 };
    const allowed = { balances: true, status: "active" } as const;

    it("clears the balance when access is gone, even if the snapshot is newer", () => {
        expect(nextBalance(older, newer, { balances: true, status: "disconnected" })).toBeNull();
        expect(nextBalance(older, newer, { balances: false, status: "active" })).toBeNull();
    });

    it("keeps the stored balance when the snapshot is null or older", () => {
        expect(nextBalance(older, null, allowed)).toBe(older);
        expect(nextBalance(newer, older, allowed)).toBe(newer);
    });

    it("takes the snapshot when nothing is stored or it is newer, a tie going to the snapshot", () => {
        expect(nextBalance(null, older, allowed)).toBe(older);
        expect(nextBalance(older, newer, allowed)).toBe(newer);
        expect(nextBalance(older, { ...older, currentMinor: 300 }, allowed)).toStrictEqual({
            ...older,
            currentMinor: 300,
        });
    });
});

describe("openingFromBank", () => {
    it("uses the currency's minor digits and subtracts the history the ledger already counted", () => {
        expect(
            openingFromBank({
                balance: { asOf: 1, currency: "KWD", currentMinor: -12_345 },
                currency: "KWD",
                history: -1.345,
            })
        ).toBe(-11);
    });

    it("refuses a balance in another currency", () => {
        expect(
            openingFromBank({
                balance: { asOf: 1, currency: "EUR", currentMinor: -12_345 },
                currency: "USD",
                history: 0,
            })
        ).toBeNull();
    });
});

describe("bank balances", () => {
    beforeEach(() => {
        vi.useFakeTimers({ now: NOW });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("asks the provider for one balance refresh a day per account, not on every ask", async () => {
        configureStripe();
        const t = setup();
        const owner = await seedProUser(t);
        const id = await insertBank(t, owner.userId, { balances: true });
        const refreshed: string[] = [];
        const restore = overrideProvider("stripe", {
            refreshBalance: (ref: BankAccountRef) => {
                refreshed.push(ref.id);
                return Effect.succeed(Option.none());
            },
        });
        try {
            await expect(authenticatedAs(t, owner).mutation(api.banking.refreshBalances, {})).resolves.toBe(1);
            const requested = await t.run((ctx) => ctx.db.get(id));
            expect(requested?.balanceRequestedAt).toBeGreaterThanOrEqual(NOW);
            await expect(authenticatedAs(t, owner).mutation(api.banking.refreshBalances, {})).resolves.toBe(0);
            await t.finishAllScheduledFunctions(vi.runAllTimers);
            expect(refreshed).toStrictEqual(["acct_1"]);

            vi.setSystemTime(NOW + 24 * 60 * 60 * 1000 + 1000);
            await expect(authenticatedAs(t, owner).mutation(api.banking.refreshBalances, {})).resolves.toBe(1);
            await t.finishAllScheduledFunctions(vi.runAllTimers);
            expect(refreshed).toStrictEqual(["acct_1", "acct_1"]);
        } finally {
            restore();
        }
    });

    it("asks only for an active account that granted balances", async () => {
        configureStripe();
        const t = setup();
        const owner = await seedProUser(t);
        await insertBank(t, owner.userId, { balances: false });
        await insertBank(t, owner.userId, { accountId: "acct_2", balances: true, status: "relink" });

        await expect(authenticatedAs(t, owner).mutation(api.banking.refreshBalances, {})).resolves.toBe(0);
        const scheduled = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
        expect(scheduled.filter(({ name }) => name === "banking:requestBalance")).toHaveLength(0);
    });

    it("leaves a user without Pro on nothing, even with a linked account", async () => {
        configureStripe();
        const t = setup();
        const owner = await seedAuthUser(t);
        await insertBank(t, owner.userId, { balances: true });

        await expect(authenticatedAs(t, owner).mutation(api.banking.refreshBalances, {})).resolves.toBe(0);
    });

    it("saves the balance a Plaid refresh returns, since /accounts/get is the only refresh it has", async () => {
        configurePlaid();
        const t = setup();
        const owner = await seedProUser(t);
        const id = await insertBank(t, owner.userId, {
            accountId: "acct_plaid",
            balances: true,
            provider: "plaid",
        });
        const balance = { asOf: NOW, currency: "USD", currentMinor: 25_000 };
        const restore = overrideProvider("plaid", {
            refreshBalance: () =>
                Effect.succeed(
                    Option.some({
                        balance,
                        balances: true,
                        connection: "item_1",
                        id: "acct_plaid",
                        institution: "Bank",
                        kind: "cash" as const,
                        last4: null,
                        name: "Checking",
                        status: "active" as const,
                    })
                ),
        });
        try {
            await expect(t.action(internal.banking.requestBalance, { id })).resolves.toBeNull();
        } finally {
            restore();
        }

        await expect(t.run((ctx) => ctx.db.get(id))).resolves.toMatchObject({ balance });
    });

    it("leaves a deleting user's rows alone until the billing erase clears them", async () => {
        configurePlaid();
        const t = setup();
        const owner = await seedProUser(t);
        const id = await insertBank(t, owner.userId, {
            accountId: "acct_plaid",
            balances: true,
            provider: "plaid",
        });
        await t.run((ctx) =>
            ctx.db.insert(
                "accountDeletionJobs",
                accountDeletionJob(owner.userId, {
                    expiresAt: NOW + 60_000,
                    phase: "purged",
                    provider: "appleServerRevoked",
                })
            )
        );
        const calls: string[] = [];
        const restore = overrideProvider("plaid", {
            account: () => {
                calls.push("account");
                return Effect.succeed({
                    balance: null,
                    balances: true,
                    connection: "item_1",
                    id: "acct_plaid",
                    institution: "Bank",
                    kind: "cash" as const,
                    last4: null,
                    name: "Checking",
                    status: "active" as const,
                });
            },
            refreshBalance: () => {
                calls.push("refreshBalance");
                return Effect.succeed(Option.none());
            },
        });
        try {
            await expect(t.action(internal.banking.requestBalance, { id })).resolves.toBeNull();
            await expect(t.action(internal.banking.refreshAccount, { id })).resolves.toBeNull();
        } finally {
            restore();
        }

        expect(calls).toStrictEqual([]);
    });

    it("marks an account for relink when the provider says its sign-in expired", async () => {
        configurePlaid();
        const t = setup();
        const owner = await seedProUser(t);
        const id = await insertBank(t, owner.userId, { accountId: "acct_plaid", provider: "plaid" });
        const restore = overrideProvider("plaid", {
            account: () => Effect.fail(new BankingError({ operation: "account", provider: "plaid", reason: "relink" })),
        });
        try {
            await expect(t.action(internal.banking.refreshAccount, { id })).resolves.toBeNull();
        } finally {
            restore();
        }

        await expect(t.run((ctx) => ctx.db.get(id))).resolves.toMatchObject({ status: "relink" });
    });

    it("stores the balance a balance event reports", async () => {
        configureStripe();
        const t = setup();
        const id = await insertBank(t, "user-1", { balances: true });
        vi.stubGlobal("fetch", stripeFetch());

        await expect(
            t.mutation(internal.banking.onEvent, { accountId: "acct_1", kind: "balance", provider: "stripe" })
        ).resolves.toBeNull();
        await t.finishAllScheduledFunctions(vi.runAllTimers);

        await expect(t.run((ctx) => ctx.db.get(id))).resolves.toMatchObject({
            balance: {
                asOf: at("2027-01-04T15:00:00Z"),
                currency: "USD",
                currentMinor: -45_000,
            },
            balances: true,
        });
    });

    it("lists the pending entries by ledger id and passes the history snapshot through", async () => {
        const t = setup();
        const owner = await seedAuthUser(t);
        await seedLedger(t, owner.userId);
        const id = await insertBank(t, owner.userId, { transactionsAsOf: NOW - 1000 });
        const lease = await claimLease(t, id);
        await file(t, id, lease, [
            bank({ amountMinor: -1000, id: "tx_posted" }),
            bank({ amountMinor: -24_015, id: "tx_pending", status: "pending" }),
        ]);

        const overview = await authenticatedAs(t, owner).query(api.banking.overview, {});

        const pendingId = await localIdOf(owner.userId, "bank:stripe:tx_pending");
        expect(overview).toMatchObject({
            accounts: [{ filesInto: "checking", pendingIds: [pendingId], transactionsAsOf: NOW - 1000 }],
        });
    });

    it("counts a charge that posted after the snapshot as still pending", async () => {
        const t = setup();
        const owner = await seedAuthUser(t);
        await seedLedger(t, owner.userId);
        const id = await insertBank(t, owner.userId, {
            balance: { asOf: NOW - 1000, currency: "USD", currentMinor: -5000 },
        });
        const lease = await claimLease(t, id);
        await file(t, id, lease, [bank({ status: "pending", transactedAt: NOW - 3000 })]);
        await file(t, id, lease, [bank({ postedAt: NOW, status: "posted", transactedAt: NOW - 3000 })]);

        const overview = await authenticatedAs(t, owner).query(api.banking.overview, {});
        const localId = await localIdOf(owner.userId, "bank:stripe:tx_1");

        expect(overview.accounts[0]).toMatchObject({ filedSeq: 1000, pendingIds: [localId] });
    });
});

describe("bank opening anchor", () => {
    beforeEach(() => {
        vi.useFakeTimers({ now: NOW });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    const linkedCard = async (t: TestClient, provider: BankingProviderName = "stripe") => {
        const owner = await seedAuthUser(t);
        await seedLedger(t, owner.userId);
        await t.mutation(internal.banking.saveAccounts, {
            accounts: [linkedAccount({ balances: true })],
            grant: null,
            provider,
            repair: false,
            userId: owner.userId,
        });

        const row = await t.run((ctx) =>
            ctx.db
                .query("bankAccounts")
                .withIndex("by_provider_and_accountId", (q) => q.eq("provider", provider).eq("accountId", "acct_1"))
                .unique()
        );
        if (row === null) {
            throw new Error("expected saveAccounts to link the card");
        }
        return { row, userId: owner.userId };
    };

    const filesIntoOf = (row: Doc<"bankAccounts">) => {
        if (row.filesInto === null || row.filesInto === undefined) {
            throw new Error("expected the bank account to file into a ledger account");
        }
        return row.filesInto;
    };

    const ledgerAccount = (t: TestClient, userId: string, localId: string) =>
        t.run((ctx) =>
            ctx.db
                .query("accounts")
                .withIndex("by_user_and_localId", (q) => q.eq("userId", userId).eq("localId", localId))
                .unique()
        );

    const derivedBalance = async (t: TestClient, userId: string, localId: string) => {
        const [account, entries] = await Promise.all([
            ledgerAccount(t, userId, localId),
            t.run((ctx) =>
                ctx.db
                    .query("transactions")
                    .withIndex("by_user_and_seq", (q) => q.eq("userId", userId))
                    .collect()
            ),
        ]);
        if (account === null) {
            throw new Error("expected the bank account's ledger row");
        }
        return entries
            .filter((entry) => entry.deletedAt === null && entry.accountId === localId)
            .reduce((total, entry) => total + (entry.income ? entry.amount : -entry.amount), account.initialBalance);
    };

    const storeBalance = (
        t: TestClient,
        id: Doc<"bankAccounts">["_id"],
        currentMinor: number,
        { asOf = NOW, currency = "USD" }: { asOf?: number; currency?: string } = {}
    ) =>
        t.mutation(internal.banking.saveAccountState, {
            accountId: "acct_1",
            balance: { asOf, currency, currentMinor },
            balances: true,
            id,
            linkSeq: 0,
            status: "active",
        });

    it("sets the opening balance of a server-created card account to what the bank reports", async () => {
        const t = setup();
        const { row, userId } = await linkedCard(t);
        const localId = filesIntoOf(row);
        const lease = await claimLease(t, row._id);
        await file(t, row._id, lease, [bank()]);
        await t.mutation(internal.banking.advanceCursor, {
            from: null,
            historyComplete: true,
            id: row._id,
            lease,
            refreshedAt: NOW + 3_600_000,
            to: "c1",
        });
        const before = await ledgerAccount(t, userId, localId);

        await storeBalance(t, row._id, -12_345, { asOf: NOW + 3_599_000 });

        const anchored = await ledgerAccount(t, userId, localId);
        expect(anchored).toMatchObject({ initialBalance: -111.11, initialBalanceUsd: null });
        expect(anchored?.seq).toBeGreaterThan(before?.seq ?? Number.POSITIVE_INFINITY);
        expect(anchored?.updatedAt).toBe((before?.updatedAt ?? 0) + 1);
        await expect(nextSeqOf(t, userId)).resolves.toMatchObject({ nextSeq: (anchored?.seq ?? 0) + 1 });
        await expect(derivedBalance(t, userId, localId)).resolves.toBeCloseTo(-123.45, 2);
        const linked = await t.run((ctx) => ctx.db.get(row._id));
        expect(linked?.anchoredAt).toBeGreaterThanOrEqual(NOW);
    });

    it("counts only posted history dated up to the snapshot", async () => {
        const t = setup();
        const { row, userId } = await linkedCard(t);
        const localId = filesIntoOf(row);
        const lease = await claimLease(t, row._id);
        await file(t, row._id, lease, [
            bank({ amountMinor: -1000, id: "tx_posted", transactedAt: NOW - 3000 }),
            bank({ amountMinor: -500, id: "tx_pending", status: "pending", transactedAt: NOW - 2000 }),
            bank({ amountMinor: -700, id: "tx_late", transactedAt: NOW - 500 }),
        ]);
        await t.mutation(internal.banking.advanceCursor, {
            from: null,
            historyComplete: true,
            id: row._id,
            lease,
            refreshedAt: NOW,
            to: "c1",
        });

        await storeBalance(t, row._id, -5000, { asOf: NOW - 1000 });

        await expect(ledgerAccount(t, userId, localId)).resolves.toMatchObject({ initialBalance: -40 });
    });

    it("leaves a charge pending at the snapshot out of the opening after it posts", async () => {
        const t = setup();
        const { row, userId } = await linkedCard(t);
        const localId = filesIntoOf(row);
        const lease = await claimLease(t, row._id);
        await file(t, row._id, lease, [
            bank({ amountMinor: -1000, id: "tx_posted_late", status: "pending", transactedAt: NOW - 3000 }),
        ]);
        await file(t, row._id, lease, [
            bank({
                amountMinor: -1000,
                id: "tx_posted_late",
                postedAt: NOW,
                status: "posted",
                transactedAt: NOW - 3000,
            }),
        ]);
        await t.mutation(internal.banking.advanceCursor, {
            from: null,
            historyComplete: true,
            id: row._id,
            lease,
            refreshedAt: NOW,
            to: "c1",
        });
        await storeBalance(t, row._id, -5000, { asOf: NOW - 1000 });

        await expect(ledgerAccount(t, userId, localId)).resolves.toMatchObject({ initialBalance: -50 });
    });

    it("waits for a Stripe refresh at or after the snapshot", async () => {
        const t = setup();
        const { row, userId } = await linkedCard(t);
        const localId = filesIntoOf(row);
        const lease = await claimLease(t, row._id);
        // The pull runs after the snapshot, but the history it lists is a refresh from before it.
        vi.setSystemTime(NOW + 5000);
        await t.mutation(internal.banking.advanceCursor, {
            from: null,
            historyComplete: true,
            id: row._id,
            lease,
            refreshedAt: NOW - 1000,
            to: "c1",
        });

        await storeBalance(t, row._id, -12_345, { asOf: NOW });

        await expect(ledgerAccount(t, userId, localId)).resolves.toMatchObject({ initialBalance: 0 });
        const early = await t.run((ctx) => ctx.db.get(row._id));
        expect(early?.anchoredAt).toBeUndefined();

        const later = await claimLease(t, row._id);
        await t.mutation(internal.banking.advanceCursor, {
            from: "c1",
            historyComplete: true,
            id: row._id,
            lease: later,
            refreshedAt: NOW,
            to: "c2",
        });

        await expect(ledgerAccount(t, userId, localId)).resolves.toMatchObject({ initialBalance: -123.45 });
    });

    it("waits for Plaid's historical backfill before anchoring", async () => {
        const t = setup();
        const { row, userId } = await linkedCard(t, "plaid");
        const localId = filesIntoOf(row);
        const lease = await claimLease(t, row._id);
        await file(t, row._id, lease, [bank()]);
        await t.mutation(internal.banking.advanceCursor, {
            from: null,
            historyComplete: false,
            id: row._id,
            lease,
            refreshedAt: NOW + 3_600_000,
            to: "c1",
        });

        await storeBalance(t, row._id, -12_345, { asOf: NOW + 3_599_000 });

        await expect(ledgerAccount(t, userId, localId)).resolves.toMatchObject({ initialBalance: 0 });
        const early = await t.run((ctx) => ctx.db.get(row._id));
        expect(early?.anchoredAt).toBeUndefined();

        const later = await claimLease(t, row._id);
        await t.mutation(internal.banking.advanceCursor, {
            from: "c1",
            historyComplete: true,
            id: row._id,
            lease: later,
            refreshedAt: NOW + 3_600_000,
            to: "c2",
        });

        await expect(ledgerAccount(t, userId, localId)).resolves.toMatchObject({ initialBalance: -111.11 });
        const anchored = await t.run((ctx) => ctx.db.get(row._id));
        expect(anchored?.anchoredAt).toBeGreaterThanOrEqual(NOW);
    });

    it("waits for a pull that lists history when a balance arrives before it", async () => {
        const t = setup();
        const { row, userId } = await linkedCard(t);
        const localId = filesIntoOf(row);

        await storeBalance(t, row._id, -12_345, { asOf: NOW - 1000 });

        await expect(ledgerAccount(t, userId, localId)).resolves.toMatchObject({ initialBalance: 0 });
        const empty = await claimLease(t, row._id);
        await t.mutation(internal.banking.advanceCursor, {
            from: null,
            historyComplete: true,
            id: row._id,
            lease: empty,
            refreshedAt: NOW,
            to: null,
        });

        await expect(ledgerAccount(t, userId, localId)).resolves.toMatchObject({ initialBalance: 0 });
        const early = await t.run((ctx) => ctx.db.get(row._id));
        expect(early?.anchoredAt).toBeUndefined();

        const lease = await claimLease(t, row._id);
        await t.mutation(internal.banking.advanceCursor, {
            from: null,
            historyComplete: true,
            id: row._id,
            lease,
            refreshedAt: NOW,
            to: "c1",
        });

        await expect(ledgerAccount(t, userId, localId)).resolves.toMatchObject({ initialBalance: -123.45 });
        const pulled = await t.run((ctx) => ctx.db.get(row._id));
        expect(pulled?.anchoredAt).toBeGreaterThanOrEqual(NOW);
    });

    it("still subtracts a filed charge the user deleted", async () => {
        const t = setup();
        const { row, userId } = await linkedCard(t);
        const localId = filesIntoOf(row);
        const lease = await claimLease(t, row._id);
        await file(t, row._id, lease, [bank({ transactedAt: NOW - 3000 })]);
        const filed = await storedEntry(t, userId, await localIdOf(userId, "bank:stripe:tx_1"));
        if (filed === null) {
            throw new Error("expected the filed charge");
        }
        await t.run((ctx) => ctx.db.patch(filed._id, { deletedAt: NOW }));
        await t.mutation(internal.banking.advanceCursor, {
            from: null,
            historyComplete: true,
            id: row._id,
            lease,
            refreshedAt: NOW,
            to: "c1",
        });

        await storeBalance(t, row._id, -12_345, { asOf: NOW - 1000 });

        await expect(ledgerAccount(t, userId, localId)).resolves.toMatchObject({ initialBalance: -111.11 });
    });

    it("never changes a matched ledger account's opening balance", async () => {
        const t = setup();
        await seedLedger(t, "user-1");
        const id = await insertBank(t, "user-1", {
            balance: { asOf: NOW, currency: "USD", currentMinor: -12_345 },
            balances: true,
            cursor: "c1",
            transactionsAsOf: NOW,
        });
        const before = await ledgerAccount(t, "user-1", "checking");

        await storeBalance(t, id, -12_345);

        await expect(ledgerAccount(t, "user-1", "checking")).resolves.toStrictEqual(before);
        const matched = await t.run((ctx) => ctx.db.get(id));
        expect(matched?.anchoredAt).toBeGreaterThanOrEqual(NOW);
    });

    it("keeps an opening balance of zero once anchored", async () => {
        const t = setup();
        const { row, userId } = await linkedCard(t);
        const localId = filesIntoOf(row);
        const lease = await claimLease(t, row._id);
        await file(t, row._id, lease, [bank({ transactedAt: NOW - 3000 })]);
        await t.mutation(internal.banking.advanceCursor, {
            from: null,
            historyComplete: true,
            id: row._id,
            lease,
            refreshedAt: NOW,
            to: "c1",
        });

        await storeBalance(t, row._id, -1234, { asOf: NOW - 1000 });
        const anchored = await ledgerAccount(t, userId, localId);
        expect(anchored).toMatchObject({ initialBalance: 0 });
        const anchoredAt = (await t.run((ctx) => ctx.db.get(row._id)))?.anchoredAt;

        const later = await claimLease(t, row._id);
        await t.mutation(internal.banking.advanceCursor, {
            from: "c1",
            historyComplete: true,
            id: row._id,
            lease: later,
            refreshedAt: NOW,
            to: "c2",
        });
        await storeBalance(t, row._id, -20_000, { asOf: NOW - 1000 });

        const after = await ledgerAccount(t, userId, localId);
        expect(after).toMatchObject({ initialBalance: 0, seq: anchored?.seq });
        const unchanged = await t.run((ctx) => ctx.db.get(row._id));
        expect(unchanged?.anchoredAt).toBe(anchoredAt);
        expect(unchanged?.balance?.currentMinor).toBe(-20_000);
    });

    it("anchors a relinked account without taking the seq of the account the link creates", async () => {
        const t = setup();
        const owner = await seedAuthUser(t);
        await seedLedger(t, owner.userId);
        const existingInto = await localIdOf(owner.userId, "bank-account:stripe:acct_old");
        await t.run((ctx) =>
            ctx.db.insert(
                "accounts",
                accountRow(owner.userId, existingInto, { kind: "liability", name: "Chase Old Card ••1111" })
            )
        );
        await insertBank(t, owner.userId, {
            accountId: "acct_old",
            balance: null,
            balances: true,
            filesInto: existingInto,
            kind: "credit",
            last4: "1111",
            cursor: "c0",
            name: "Old Card",
            transactionsAsOf: NOW,
        });

        await t.mutation(internal.banking.saveAccounts, {
            accounts: [
                {
                    balance: { asOf: NOW, currency: "USD", currentMinor: -12_345 },
                    balances: true,
                    id: "acct_old",
                    connection: "acct_old",
                    institution: "Chase",
                    kind: "credit",
                    last4: "1111",
                    name: "Old Card",
                    status: "active",
                },
                linkedAccount({ balances: true }),
            ],
            grant: null,
            provider: "stripe",
            repair: false,
            userId: owner.userId,
        });

        const anchored = await ledgerAccount(t, owner.userId, existingInto);
        const created = await ledgerAccount(
            t,
            owner.userId,
            await localIdOf(owner.userId, "bank-account:stripe:acct_1")
        );
        expect(anchored).toMatchObject({ initialBalance: -123.45 });
        expect(created?.seq).not.toBe(anchored?.seq);
        await expect(nextSeqOf(t, owner.userId)).resolves.toMatchObject({ nextSeq: (anchored?.seq ?? 0) + 1 });
    });
});

describe("bank relink under new ids", () => {
    type BankRow = WithoutSystemFields<Doc<"bankAccounts">>;
    const LINKED = { institution: "Chase", kind: "cash", last4: "4242", name: "Checking" } as const;

    beforeEach(() => {
        vi.useFakeTimers({ now: NOW });
        configurePlaid();
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllEnvs();
    });

    const fresh = (overrides: Partial<BankAccount> = {}) =>
        linkedAccount({ ...LINKED, connection: "item_new", id: "acct_new", ...overrides });

    const charge = (id: string, day: string, overrides: Partial<Tx> = {}) =>
        bank({ id, transactedAt: at(`${day}T15:00:00Z`), ...overrides });

    const endedLink = async (t: TestClient, txs: Tx[] = [], overrides: Partial<BankRow> = {}) => {
        const owner = await seedProUser(t);
        const { userId } = owner;
        await seedLedger(t, userId, {
            accounts: [accountRow(userId, "checking", { name: "House money" }), accountRow(userId, "cash")],
        });
        const id = await insertBank(t, userId, {
            ...LINKED,
            connection: "item_old",
            cursor: "old",
            provider: "plaid",
            ...overrides,
        });
        await file(t, id, await claimLease(t, id), txs);
        await t.run((ctx) => ctx.db.patch(id, { pullLease: undefined, status: "disconnected" }));
        return { id, owner, userId };
    };

    const save = (
        t: TestClient,
        userId: string,
        accounts: BankAccount[] = [fresh()],
        grant: string | null = null,
        provider: BankingProviderName = "plaid"
    ) => {
        // A link comes after everything the ended one filed, which a clock standing still would deny.
        vi.setSystemTime(Date.now() + 1000);
        return t.mutation(internal.banking.saveAccounts, { accounts, grant, provider, repair: false, userId });
    };

    const pullPage = async (
        t: TestClient,
        id: Doc<"bankAccounts">["_id"],
        transactions: Tx[],
        whole = true,
        provider: BankingProviderName = "plaid"
    ) => {
        const cursors: (string | null)[] = [];
        const restore = overrideProvider(provider, {
            transactions: (_, cursor) => {
                cursors.push(Option.getOrNull(cursor));
                return Effect.succeed({
                    cursor: Option.some("next"),
                    historyComplete: whole,
                    refreshedAt: Option.some(NOW),
                    transactions,
                });
            },
        });
        try {
            await t.action(internal.banking.pull, { id });
        } finally {
            restore();
        }
        return cursors;
    };

    // Running every timer at once would start the later pulls before the first one ends.
    const passTwoDays = async (t: TestClient) => {
        vi.advanceTimersByTime(60_000);
        await t.finishInProgressScheduledFunctions();
        for (let hour = 0; hour < 50; hour += 1) {
            vi.advanceTimersByTime(60 * 60_000);
            await t.finishInProgressScheduledFunctions();
        }
    };

    const bankRows = (t: TestClient) => t.run((ctx) => ctx.db.query("bankAccounts").collect());

    const live = (t: TestClient) =>
        t.run(async (ctx) =>
            (await ctx.db.query("transactions").collect())
                .filter((row) => row.deletedAt === null)
                .map((row) => `${isoDay(row.date, 0)} ${row.note} ${row.income ? row.amount : -row.amount}`)
                .toSorted()
        );

    // As every record filed before the bank's own direction and currency were stored.
    const forgetSides = (t: TestClient) =>
        t.run(async (ctx) => {
            for (const record of await ctx.db.query("bankEntries").collect()) {
                await ctx.db.patch(record._id, { currency: undefined, income: undefined });
            }
        });

    const editRow = async (t: TestClient, userId: string, oldId: string, patch: Partial<TxRow>) => {
        const row = await storedEntry(t, userId, await localIdOf(userId, `bank:plaid:${oldId}`));
        await t.run((ctx) =>
            ctx.db.patch(row?._id ?? fail("expected the filed row"), { updatedAt: NOW + 50, ...patch })
        );
    };

    it("continues the ended account, renamed ledger account and all, and files only what came after", async () => {
        const t = setup();
        const { id, userId } = await endedLink(t, [charge("a", "2027-01-01"), charge("b", "2027-01-02")]);
        const before = (await bankRows(t))[0]?.filedSeq ?? fail("expected a filed seq");

        await expect(save(t, userId)).resolves.toMatchObject({ added: [], kind: "saved" });
        const cursors = await pullPage(t, id, [
            charge("new_a", "2027-01-01"),
            charge("new_b", "2027-01-02"),
            charge("new_gap", "2027-01-04", { description: "Lunch" }),
        ]);

        // The old cursor would skip what happened between the two links.
        expect(cursors).toStrictEqual([null]);
        await expect(live(t)).resolves.toStrictEqual([
            "2027-01-01 Coffee -12.34",
            "2027-01-02 Coffee -12.34",
            "2027-01-04 Lunch -12.34",
        ]);
        const rows = await bankRows(t);
        expect(rows).toMatchObject([{ _id: id, accountId: "acct_new", filesInto: "checking", status: "active" }]);
        expect(rows[0]?.filedSeq).toBeGreaterThan(before);
        await expect(t.run((ctx) => ctx.db.query("accounts").collect())).resolves.toHaveLength(2);
    });

    it("keeps both of two equal purchases when the ended link had seen only one", async () => {
        const t = setup();
        const { id, userId } = await endedLink(t, [charge("a", "2027-01-02")]);
        await save(t, userId);

        await pullPage(t, id, [charge("new_a", "2027-01-02"), charge("new_b", "2027-01-02")]);

        await expect(live(t)).resolves.toStrictEqual(["2027-01-02 Coffee -12.34", "2027-01-02 Coffee -12.34"]);
    });

    it("files a purchase that only looks like one of the ended link's when the amount, day or direction differs", async () => {
        const t = setup();
        const { id, userId } = await endedLink(t, [charge("a", "2027-01-02")]);
        await save(t, userId);

        await pullPage(t, id, [
            charge("refund", "2027-01-02", { amountMinor: 1234 }),
            charge("dearer", "2027-01-02", { amountMinor: -1235 }),
            charge("next_day", "2027-01-03"),
            charge("new_a", "2027-01-02"),
        ]);

        await expect(live(t)).resolves.toStrictEqual([
            "2027-01-02 Coffee -12.34",
            "2027-01-02 Coffee -12.35",
            "2027-01-02 Coffee 12.34",
            "2027-01-03 Coffee -12.34",
        ]);
    });

    it.each([true, false])(
        "leaves edited, moved and deleted charges as the user left them (older records: %s)",
        async (isOld) => {
            const t = setup();
            const days = ["2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"] as const;
            const { id, userId } = await endedLink(
                t,
                days.map((day, index) => charge(`old_${index}`, day))
            );
            await editRow(t, userId, "old_0", { amount: 7, date: at("2026-12-10T15:00:00Z"), note: "Treat" });
            await editRow(t, userId, "old_1", { accountId: "cash" });
            await editRow(t, userId, "old_2", { currency: "EUR" });
            await editRow(t, userId, "old_3", { deletedAt: NOW });
            await editRow(t, userId, "old_4", { income: true });
            if (isOld) {
                await forgetSides(t);
            }
            const stored = () => t.run((ctx) => ctx.db.query("transactions").collect());
            const before = await stored();

            await save(t, userId);
            await pullPage(
                t,
                id,
                days.map((day, index) => charge(`new_${index}`, day))
            );

            await expect(stored()).resolves.toStrictEqual(before);
        }
    );

    it("does not bring back a deleted charge when a lookalike comes first on another chunk", async () => {
        const t = setup();
        const { id, userId } = await endedLink(t, [charge("a", "2027-01-02")]);
        await editRow(t, userId, "a", { deletedAt: NOW });
        await save(t, userId);
        const filler = Array.from({ length: 100 }, (_, index) => charge(`f_${index}`, "2026-12-01"));

        await pullPage(t, id, [
            charge("roasters", "2027-01-02", { description: "Coffee Roasters" }),
            ...filler.map((tx, index) => ({ ...tx, amountMinor: index < 99 ? 0 : -1 })),
            charge("new_a", "2027-01-02"),
        ]);

        const shown = await live(t);
        expect(shown.filter((line) => line.startsWith("2027"))).toStrictEqual(["2027-01-02 Coffee Roasters -12.34"]);
    });

    it("waits for the whole history, so half of it cannot hide a purchase behind a deleted one", async () => {
        const t = setup();
        const { id, userId } = await endedLink(t, [charge("a", "2027-01-02")]);
        await editRow(t, userId, "a", { deletedAt: NOW });
        await save(t, userId);
        const roasters = charge("roasters", "2027-01-02", { description: "Coffee Roasters" });

        await pullPage(t, id, [roasters], false);
        await expect(live(t)).resolves.toStrictEqual([]);
        await expect(pullPage(t, id, [roasters, charge("new_a", "2027-01-02")])).resolves.toStrictEqual([null]);

        await expect(live(t)).resolves.toStrictEqual(["2027-01-02 Coffee Roasters -12.34"]);
    });

    it("shows a purchase from another merchant even when its lookalike was deleted", async () => {
        const t = setup();
        const { id, userId } = await endedLink(t, [charge("a", "2027-01-02")]);
        await editRow(t, userId, "a", { deletedAt: NOW });
        await save(t, userId);

        await pullPage(t, id, [charge("bakery", "2027-01-02", { description: "Bakery" })]);

        await expect(live(t)).resolves.toStrictEqual(["2027-01-02 Bakery -12.34"]);
    });

    it("keeps an edit on its own charge when another merchant charged the same that day", async () => {
        const t = setup();
        const { id, userId } = await endedLink(t, [charge("a", "2027-01-02")]);
        await editRow(t, userId, "a", { categoryId: "salary" });
        await save(t, userId);

        await pullPage(t, id, [
            charge("new_a", "2027-01-02"),
            charge("bakery", "2027-01-02", { description: "Bakery" }),
        ]);

        await expect(live(t)).resolves.toHaveLength(2);
        await expect(storedEntry(t, userId, await localIdOf(userId, "bank:plaid:a"))).resolves.toMatchObject({
            categoryId: "salary",
            note: "Coffee",
        });
    });

    it("does not let a hold take a posted purchase and delete it when the hold drops", async () => {
        const t = setup();
        const { id, userId } = await endedLink(t, [charge("a", "2027-01-02")]);
        await editRow(t, userId, "a", { categoryId: "salary" });
        await forgetSides(t);
        await save(t, userId);
        await pullPage(t, id, [charge("hold", "2027-01-02", { status: "pending" }), charge("new_a", "2027-01-02")]);

        await pullPage(t, id, [charge("hold", "2027-01-02", { amountMinor: 0, status: "void" })]);

        await expect(live(t)).resolves.toStrictEqual(["2027-01-02 Coffee -12.34"]);
        await expect(storedEntry(t, userId, await localIdOf(userId, "bank:plaid:a"))).resolves.toMatchObject({
            categoryId: "salary",
            deletedAt: null,
        });
    });

    it("files a purchase made days after a deleted hold that never posted", async () => {
        const t = setup();
        const { id, userId } = await endedLink(t, [charge("hold", "2027-01-02", { status: "pending" })]);
        await editRow(t, userId, "hold", { deletedAt: NOW });
        await save(t, userId);

        await pullPage(t, id, [charge("new", "2027-01-04")]);

        await expect(live(t)).resolves.toStrictEqual(["2027-01-04 Coffee -12.34"]);
    });

    it("keeps an edit on its own charge when the bank respells it and a lookalike comes first", async () => {
        const t = setup();
        const { id, userId } = await endedLink(t, [charge("a", "2027-01-02")]);
        await editRow(t, userId, "a", { amount: 7 });
        await save(t, userId);

        await pullPage(t, id, [
            charge("bakery", "2027-01-02", { description: "Bakery" }),
            charge("new_a", "2027-01-02", { description: "COFFEE" }),
        ]);

        await expect(live(t)).resolves.toStrictEqual(["2027-01-02 Bakery -12.34", "2027-01-02 COFFEE -7"]);
    });

    it("drops a hold that posted for more as the account's only charge", async () => {
        const t = setup();
        const { id, userId } = await endedLink(t, [charge("hold", "2027-01-02", { status: "pending" })]);
        await save(t, userId);

        await pullPage(t, id, [charge("new", "2027-01-03", { amountMinor: -1400 })]);

        await expect(live(t)).resolves.toStrictEqual(["2027-01-03 Coffee -14"]);
    });

    it("keeps both of two equal purchases when the provider kept one of their ids", async () => {
        const t = setup();
        const { id, userId } = await endedLink(t, [charge("a", "2027-01-02")]);
        await save(t, userId);

        await pullPage(t, id, [charge("new", "2027-01-02"), charge("a", "2027-01-02")]);

        await expect(live(t)).resolves.toHaveLength(2);
    });

    it("stops waiting after a day for a history the provider never calls whole", async () => {
        const t = setup();
        const { id, userId } = await endedLink(t, [charge("a", "2027-01-02")]);
        await save(t, userId);
        const page = [charge("new_a", "2027-01-02"), charge("gap", "2027-01-04")];

        await pullPage(t, id, page, false);
        await expect(live(t)).resolves.toHaveLength(1);
        vi.setSystemTime(NOW + DAY_MS + 60_000);
        await pullPage(t, id, page, false);

        await expect(live(t)).resolves.toStrictEqual(["2027-01-02 Coffee -12.34", "2027-01-04 Coffee -12.34"]);
    });

    it("asks for the history again after a day even when no webhook ever comes", async () => {
        const t = setup();
        const { userId } = await endedLink(t);
        let pulls = 0;
        const restore = overrideProvider("plaid", {
            transactions: () => {
                pulls += 1;
                return Effect.succeed({
                    cursor: Option.some("half"),
                    historyComplete: false,
                    refreshedAt: Option.some(NOW),
                    transactions: [charge("gap", "2027-01-04")],
                });
            },
        });
        try {
            await save(t, userId);
            await passTwoDays(t);
        } finally {
            restore();
        }

        // The first pull, the one after the wait, then once an hour for a day.
        expect(pulls).toBe(26);
        await expect(live(t)).resolves.toStrictEqual(["2027-01-04 Coffee -12.34"]);
    });

    it("does not match a charge of unknown direction while half the history may hide its opposite", async () => {
        const t = setup();
        const { id, userId } = await endedLink(t, [charge("a", "2027-01-02")]);
        await editRow(t, userId, "a", { deletedAt: NOW });
        await forgetSides(t);
        await save(t, userId);
        vi.setSystemTime(NOW + DAY_MS + 60_000);

        await pullPage(t, id, [charge("refund", "2027-01-02", { amountMinor: 1234 })], false);

        await expect(live(t)).resolves.toStrictEqual(["2027-01-02 Coffee 12.34"]);
    });

    it("lists everything again once the history is whole, so a hold filed twice in the meantime goes", async () => {
        const t = setup();
        const { id, userId } = await endedLink(t, [charge("hold", "2027-01-02", { status: "pending" })]);
        await save(t, userId);
        vi.setSystemTime(NOW + DAY_MS + 60_000);
        const page = [charge("posted", "2027-01-02")];

        await pullPage(t, id, page, false);
        await expect(live(t)).resolves.toHaveLength(2);
        const cursors = await pullPage(t, id, page);

        expect(cursors).toStrictEqual([null]);
        await expect(live(t)).resolves.toStrictEqual(["2027-01-02 Coffee -12.34"]);
    });

    it("keeps both charges when a retained id comes back after a new one took its row", async () => {
        const t = setup();
        const { id, userId } = await endedLink(t, [charge("a", "2027-01-02")]);
        await save(t, userId);
        vi.setSystemTime(NOW + DAY_MS + 60_000);

        await pullPage(t, id, [charge("new", "2027-01-02")], false);
        await pullPage(t, id, [charge("new", "2027-01-02"), charge("a", "2027-01-02")]);

        await expect(live(t)).resolves.toStrictEqual(["2027-01-02 Coffee -12.34", "2027-01-02 Coffee -12.34"]);
    });

    it("keeps a new hold that took the row of one the bank voids under its old id", async () => {
        const t = setup();
        const { id, userId } = await endedLink(t, [charge("a", "2027-01-02", { status: "pending" })]);
        await save(t, userId);

        await pullPage(t, id, [
            charge("a", "2027-01-02", { amountMinor: 0, status: "void" }),
            charge("new", "2027-01-02", { status: "pending" }),
        ]);

        await expect(live(t)).resolves.toStrictEqual(["2027-01-02 Coffee -12.34"]);
    });

    it("files an equal purchase made later on the day of a deleted hold", async () => {
        const t = setup();
        const { id, userId } = await endedLink(t, [
            charge("a", "2027-01-02", { status: "pending", transactedAt: at("2027-01-02T10:00:00Z") }),
        ]);
        await editRow(t, userId, "a", { deletedAt: NOW });
        await save(t, userId);

        await pullPage(t, id, [charge("sale", "2027-01-02", { transactedAt: at("2027-01-02T19:00:00Z") })]);

        await expect(live(t)).resolves.toStrictEqual(["2027-01-02 Coffee -12.34"]);
    });

    it("keeps an old hold when Stripe's history may not reach back to it", async () => {
        configureStripe();
        const t = setup();
        const { id, userId } = await endedLink(t, [charge("hold", "2026-12-20", { status: "pending" })], {
            provider: "stripe",
        });
        await save(t, userId, [fresh()], null, "stripe");

        await pullPage(t, id, [charge("new", "2027-01-04", { description: "Lunch" })], true, "stripe");

        await expect(live(t)).resolves.toStrictEqual(["2026-12-20 Coffee -12.34", "2027-01-04 Lunch -12.34"]);
    });

    it("gives every equal purchase a record of its own when the new link reports them all again", async () => {
        const t = setup();
        // More than there are passes, or a later pass would make up for a record given away twice.
        const rides = (name: string) =>
            Array.from({ length: 8 }, (_, index) => charge(`${name}_${index}`, "2027-01-02"));
        const { id, userId } = await endedLink(t, rides("old"));
        await save(t, userId);

        await pullPage(t, id, rides("new"));

        await expect(live(t)).resolves.toHaveLength(8);
    });

    it("does not settle a hold weeks later because an equal charge beside it is in the same batch", async () => {
        const t = setup();
        const { id, userId } = await endedLink(t, [charge("hold", "2026-12-10", { status: "pending" })]);
        await editRow(t, userId, "hold", { amount: 7 });
        await save(t, userId);

        await pullPage(t, id, [
            charge("bakery", "2026-12-14", { description: "Bakery" }),
            charge("coffee", "2027-01-04"),
        ]);

        await expect(live(t)).resolves.toStrictEqual(["2026-12-14 Bakery -12.34", "2027-01-04 Coffee -12.34"]);
    });

    it("reads equal charges once per batch, so hundreds of them fit the database's scan limit", async () => {
        const t = convexTest({ modules, schema, transactionLimits: true });
        mcpTest.register(t);
        revenuecatTest.register(t);
        const { id, userId } = await endedLink(t, [charge("a", "2027-01-02")]);
        await t.run(async (ctx) => {
            const seed = (await ctx.db.query("bankEntries").first()) ?? fail("expected the filed record");
            const { _creationTime, _id, ...record } = seed;
            await Promise.all(
                Array.from({ length: 329 }, (_, index) =>
                    ctx.db.insert("bankEntries", { ...record, key: `bank:plaid:seed_${index}` })
                )
            );
        });
        await save(t, userId);
        const credits = Array.from({ length: 100 }, (_, index) =>
            charge(`in_${index}`, "2027-01-02", { amountMinor: 1234 })
        );

        const lease = await claimLease(t, id);
        await expect(
            t.mutation(internal.banking.claimRecords, { id, lease, pass: "same", txs: credits })
        ).resolves.toBeTruthy();
    });

    it("does not end a connection a live account shares when two unlinks of one row race", async () => {
        const t = setup();
        const { id, owner, userId } = await endedLink(t);
        await insertBank(t, userId, { accountId: "acct_2", connection: "item_old", provider: "plaid" });
        let ended = 0;
        const restore = overrideProvider("plaid", {
            disconnect: () => {
                ended += 1;
                return Effect.void;
            },
        });
        try {
            const unlink = () => authenticatedAs(t, owner).action(api.banking.unlink, { id });
            await expect(Promise.all([unlink(), unlink()])).resolves.toStrictEqual([true, true]);
        } finally {
            restore();
        }

        expect(ended).toBe(0);
    });

    it("keeps the charge that took a retained id's row when that id comes back later and is voided", async () => {
        const t = setup();
        const { id, userId } = await endedLink(t, [charge("a", "2027-01-02")]);
        await save(t, userId);
        await pullPage(t, id, [charge("new", "2027-01-02")]);

        await pullPage(t, id, [charge("a", "2027-01-02")]);
        await expect(live(t)).resolves.toHaveLength(2);
        await pullPage(t, id, [charge("a", "2027-01-02", { amountMinor: 0, status: "void" })]);

        await expect(live(t)).resolves.toStrictEqual(["2027-01-02 Coffee -12.34"]);
    });

    it.each([
        { change: {}, left: "2027-01-02 Coffee -7" },
        { change: { deletedAt: NOW }, left: "2027-01-02 Coffee -7" },
        { change: { amount: 9 }, left: "2027-01-02 Coffee -9" },
    ])("keeps one charge and the last edit when a hold posts on half a history ($left)", async ({ change, left }) => {
        const t = setup();
        const { id, userId } = await endedLink(t, [charge("hold", "2027-01-02", { status: "pending" })]);
        await editRow(t, userId, "hold", { amount: 7 });
        await save(t, userId);
        vi.setSystemTime(NOW + DAY_MS + 60_000);
        const page = [charge("posted", "2027-01-02")];

        await pullPage(t, id, page, false);
        await expect(live(t)).resolves.toStrictEqual(["2027-01-02 Coffee -12.34", "2027-01-02 Coffee -7"]);
        if (Object.keys(change).length > 0) {
            await editRow(t, userId, "posted", change);
        }
        await pullPage(t, id, page);

        await expect(live(t)).resolves.toStrictEqual([left]);
    });

    it("does not hide a second purchase behind the copy the user deleted", async () => {
        const t = setup();
        const { id, userId } = await endedLink(t, [charge("hold", "2027-01-02", { status: "pending" })]);
        await save(t, userId);
        vi.setSystemTime(NOW + DAY_MS + 60_000);
        await pullPage(t, id, [charge("posted", "2027-01-02")], false);
        await editRow(t, userId, "posted", { deletedAt: NOW });
        // Enough to put the second purchase in the next batch, which reads what the first one left.
        const others = Array.from({ length: 100 }, (_, index) =>
            charge(`other_${index}`, "2027-01-03", { amountMinor: -1 - index, description: "Lunch" })
        );

        await pullPage(t, id, [charge("posted", "2027-01-02"), ...others, charge("second", "2027-01-02")]);

        const coffees = (await live(t)).filter((row) => row.includes("Coffee"));
        expect(coffees).toStrictEqual(["2027-01-02 Coffee -12.34", "2027-01-02 Coffee -12.34"]);
    });

    it.each([{ amountMinor: 1234 }, { currency: "EUR" }])(
        "files a charge beside an old one the new link no longer lists when it differs in %o",
        async (difference) => {
            const t = setup();
            const { id, userId } = await endedLink(t, [charge("a", "2027-01-02")]);
            await save(t, userId);

            await pullPage(t, id, [charge("new", "2027-01-02", difference)]);

            await expect(live(t)).resolves.toHaveLength(2);
        }
    );

    it("leaves nothing when the user deleted both the hold and the charge half a history filed beside it", async () => {
        const t = setup();
        const { id, userId } = await endedLink(t, [charge("hold", "2027-01-02", { status: "pending" })]);
        await save(t, userId);
        vi.setSystemTime(NOW + DAY_MS + 60_000);
        const page = [charge("posted", "2027-01-02")];
        await pullPage(t, id, page, false);
        await editRow(t, userId, "hold", { deletedAt: NOW });
        await editRow(t, userId, "posted", { deletedAt: NOW });

        await pullPage(t, id, page);

        await expect(live(t)).resolves.toStrictEqual([]);
    });

    it("files a purchase under the old id of a hold that half a history filed twice", async () => {
        const t = setup();
        const { id, userId } = await endedLink(t, [charge("hold", "2027-01-02", { status: "pending" })]);
        await save(t, userId);
        vi.setSystemTime(NOW + DAY_MS + 60_000);
        const page = [charge("posted", "2027-01-02")];
        await pullPage(t, id, page, false);
        await pullPage(t, id, page);

        await pullPage(t, id, [charge("hold", "2027-01-02")]);

        await expect(live(t)).resolves.toStrictEqual(["2027-01-02 Coffee -12.34", "2027-01-02 Coffee -12.34"]);
    });

    it.each([
        { isDeleted: false, name: "untouched" },
        { isDeleted: true, name: "deleted" },
    ])("removes an $name copy with its match, so no later link can hide a new hold in it", async ({ isDeleted }) => {
        const t = setup();
        const { id, userId } = await endedLink(t, [charge("hold", "2027-01-02", { status: "pending" })]);
        await save(t, userId);
        vi.setSystemTime(NOW + DAY_MS + 60_000);
        const page = [charge("posted", "2027-01-02")];
        await pullPage(t, id, page, false);
        const before = (await bankRows(t))[0]?.filedSeq ?? fail("expected a filed seq");
        if (isDeleted) {
            await editRow(t, userId, "posted", { deletedAt: NOW });
        }
        const lease = await claimLease(t, id);
        for (const pass of ["kept", "same", "unproven", "merchant", "renamed", "settled"] as const) {
            await t.mutation(internal.banking.claimRecords, { id, lease, pass, txs: page });
        }
        // Stopped before filing. The devices still learn that the copy went.
        await expect(live(t)).resolves.toHaveLength(1);
        expect((await bankRows(t))[0]?.filedSeq).toBeGreaterThanOrEqual(isDeleted ? before : before + 1);
        await t.run((ctx) => ctx.db.patch(id, { pullLease: undefined, status: "disconnected" }));
        await save(t, userId, [fresh({ id: "acct_third" })]);

        await pullPage(t, id, [
            charge("third_posted", "2027-01-02"),
            charge("third_hold", "2027-01-02", { status: "pending" }),
        ]);

        await expect(live(t)).resolves.toStrictEqual(["2027-01-02 Coffee -12.34", "2027-01-02 Coffee -12.34"]);
    });

    it("keeps one retry an hour whatever webhooks come, and none for a link since replaced", async () => {
        const t = setup();
        const { id, userId } = await endedLink(t);
        const asked: string[] = [];
        const restore = overrideProvider("plaid", {
            transactions: (ref) => {
                asked.push(ref.id);
                return Effect.succeed({
                    cursor: Option.none<string>(),
                    historyComplete: false,
                    refreshedAt: Option.none<number>(),
                    transactions: [],
                });
            },
        });
        const passHours = async (hours: number) => {
            asked.length = 0;
            for (let hour = 0; hour < hours; hour += 1) {
                vi.advanceTimersByTime(60 * 60_000);
                await t.finishInProgressScheduledFunctions();
            }
            return asked.length;
        };
        try {
            await save(t, userId);
            vi.advanceTimersByTime(60_000);
            await t.finishInProgressScheduledFunctions();
            await passHours(25);
            await t.action(internal.banking.pull, { id });
            await t.action(internal.banking.pull, { id });
            await expect(passHours(3)).resolves.toBe(3);

            await t.run((ctx) => ctx.db.patch(id, { status: "disconnected" }));
            await save(t, userId, [fresh({ id: "acct_third" })]);
            // Only the new link's first pull; its own retries start after its own wait.
            await expect(passHours(5)).resolves.toBe(1);
        } finally {
            restore();
        }
    });

    it("drops the copy of a respelled charge that half a history filed twice", async () => {
        const t = setup();
        const { id, userId } = await endedLink(t, [charge("a", "2027-01-02")]);
        await editRow(t, userId, "a", { note: "With Ana" });
        await save(t, userId);
        vi.setSystemTime(NOW + DAY_MS + 60_000);
        const page = [charge("new", "2027-01-02", { description: "Blue Bottle" })];

        await pullPage(t, id, page, false);
        await expect(live(t)).resolves.toHaveLength(2);
        await pullPage(t, id, page);

        await expect(live(t)).resolves.toStrictEqual(["2027-01-02 With Ana -12.34"]);
    });

    it.each([
        { hour: "19", voids: [] },
        { hour: "10", voids: [charge("a", "2027-01-02", { amountMinor: 0, status: "void" })] },
    ])("files an equal hold that follows a deleted one at $hour:00", async ({ hour, voids }) => {
        const t = setup();
        const { id, userId } = await endedLink(t, [
            charge("a", "2027-01-02", { status: "pending", transactedAt: at("2027-01-02T10:00:00Z") }),
        ]);
        await editRow(t, userId, "a", { deletedAt: NOW });
        await save(t, userId);

        await pullPage(t, id, [
            ...voids,
            charge("sale", "2027-01-02", { status: "pending", transactedAt: at(`2027-01-02T${hour}:00:00Z`) }),
        ]);

        await expect(live(t)).resolves.toStrictEqual(["2027-01-02 Coffee -12.34"]);
    });

    it("files a refund when the charge of unknown direction beside it moved days and only its posting time holds", async () => {
        const t = setup();
        const postedAt = at("2027-01-06T12:00:00Z");
        const { id, userId } = await endedLink(t, [charge("a", "2027-01-02", { postedAt })]);
        await editRow(t, userId, "a", { deletedAt: NOW });
        await forgetSides(t);
        await save(t, userId);

        await pullPage(t, id, [
            charge("refund", "2027-01-02", { amountMinor: 1234 }),
            charge("new_a", "2027-01-06", { postedAt }),
        ]);

        // The refund must show; the purchase does too, since nothing says which of the two was deleted.
        await expect(live(t)).resolves.toStrictEqual(["2027-01-02 Coffee 12.34", "2027-01-06 Coffee -12.34"]);
    });

    it("voids a hold the bank dropped on an account with nothing else to report", async () => {
        const t = setup();
        const { id, userId } = await endedLink(t, [charge("hold", "2027-01-02", { status: "pending" })]);
        await save(t, userId);

        await pullPage(t, id, []);

        await expect(live(t)).resolves.toStrictEqual([]);
    });

    it.each([
        { failures: 1, pulls: 3 },
        { failures: 1000, pulls: 26 },
    ])("asks again when the bank fails after the wait, but not forever ($failures failures)", async (expected) => {
        const t = setup();
        const { userId } = await endedLink(t);
        let pulls = 0;
        const restore = overrideProvider("plaid", {
            transactions: () => {
                pulls += 1;
                return pulls > 1 && pulls <= 1 + expected.failures
                    ? Effect.fail(
                          new BankingError({ operation: "transactions", provider: "plaid", reason: "transport" })
                      )
                    : Effect.succeed({
                          cursor: Option.some("half"),
                          historyComplete: pulls > 1,
                          refreshedAt: Option.some(NOW),
                          transactions: [charge("gap", "2027-01-04")],
                      });
            },
        });
        try {
            await save(t, userId);
            await passTwoDays(t);
        } finally {
            restore();
        }

        expect(pulls).toBe(expected.pulls);
    });

    it.each([
        { first: { cursor: Option.none<string>(), transactions: [] }, name: "nothing" },
        { first: { cursor: Option.some("half"), transactions: [charge("posted", "2027-01-02")] }, name: "a part" },
    ])("asks again when the bank has $name ready after the wait and no webhook comes", async ({ first }) => {
        const t = setup();
        const { userId } = await endedLink(t, [charge("hold", "2027-01-02", { status: "pending" })]);
        let pulls = 0;
        const restore = overrideProvider("plaid", {
            transactions: () => {
                pulls += 1;
                return Effect.succeed(
                    pulls < 4
                        ? { ...first, historyComplete: false, refreshedAt: Option.none<number>() }
                        : {
                              cursor: Option.some("whole"),
                              historyComplete: true,
                              refreshedAt: Option.some(NOW),
                              transactions: [charge("posted", "2027-01-02"), charge("gap", "2027-01-04")],
                          }
                );
            },
        });
        try {
            await save(t, userId);
            await passTwoDays(t);
        } finally {
            restore();
        }

        // Once the history is whole nothing asks any more.
        expect(pulls).toBe(4);
        await expect(live(t)).resolves.toStrictEqual(["2027-01-02 Coffee -12.34", "2027-01-04 Coffee -12.34"]);
    });

    it("reads the ledger only for charges that could match, so months of one fare fit the read limits", async () => {
        const t = convexTest({ modules, schema, transactionLimits: true });
        mcpTest.register(t);
        revenuecatTest.register(t);
        const { id, userId } = await endedLink(t, [charge("a", "2027-01-02")]);
        // Sixty rides a day for 70 days, written in parts that fit the same limits.
        for (const part of [0, 1, 2, 3]) {
            await t.run(async (ctx) => {
                const seed = (await ctx.db.query("bankEntries").first()) ?? fail("expected the filed record");
                const { _creationTime, _id, ...record } = seed;
                await Promise.all(
                    Array.from({ length: 1050 }, (_, index) => {
                        const ride = part * 1050 + index;
                        return ctx.db.insert("bankEntries", {
                            ...record,
                            date: seed.date - Math.floor(ride / 60) * DAY_MS,
                            key: `bank:plaid:seed_${ride}`,
                            localId: `seed_${ride}`,
                        });
                    })
                );
            });
        }
        await save(t, userId);
        const txs = Array.from({ length: 10 }, (_, index) =>
            charge(`in_${index}`, "2027-01-02", {
                amountMinor: 1234,
                transactedAt: at("2027-01-02T15:00:00Z") - index * 7 * DAY_MS,
            })
        );

        const lease = await claimLease(t, id);
        await expect(t.mutation(internal.banking.claimRecords, { id, lease, pass: "same", txs })).resolves.toBeTruthy();
    });

    it("gets through a day of equal charges within the database's read limits", async () => {
        const t = convexTest({ modules, schema, transactionLimits: true });
        mcpTest.register(t);
        revenuecatTest.register(t);
        const old = Array.from({ length: 45 }, (_, index) => charge(`old_${index}`, "2027-01-02"));
        const { id, userId } = await endedLink(t, old);
        await save(t, userId);
        const credits = Array.from({ length: 100 }, (_, index) =>
            charge(`in_${index}`, "2027-01-02", { amountMinor: 1234 })
        );

        const lease = await claimLease(t, id);
        for (const pass of ["same", "renamed", "settled"] as const) {
            await expect(
                t.mutation(internal.banking.claimRecords, { id, lease, pass, txs: credits })
            ).resolves.toBeTruthy();
        }
    });

    it("files a refund of a purchase whose direction the user changed", async () => {
        // The purchase comes back respelled, so only its amount gives the two away as a pair.
        const refunded = [
            charge("refund", "2027-01-02", { amountMinor: 1234 }),
            charge("new_a", "2027-01-02", { description: "COFFEE" }),
        ];
        for (const isOld of [false, true]) {
            const t = setup();
            const { id, userId } = await endedLink(t, [charge("a", "2027-01-02")]);
            await editRow(t, userId, "a", { income: true });
            if (isOld) {
                await forgetSides(t);
            }
            await save(t, userId);

            await pullPage(t, id, refunded);

            // An older record cannot say which of the two it is, so both are filed rather than one lost.
            await expect(live(t)).resolves.toStrictEqual([
                ...(isOld ? ["2027-01-02 COFFEE -12.34"] : ["2027-01-02 COFFEE 12.34"]),
                ...(isOld ? ["2027-01-02 Coffee 12.34"] : []),
                "2027-01-02 Coffee 12.34",
            ]);
        }
    });

    it.each([
        { isOld: false, text: "COFFEE" },
        { isOld: true, text: "Coffee" },
    ])("keeps a charge that became a transfer as that transfer (older record: $isOld)", async ({ isOld, text }) => {
        const t = setup();
        const { id, userId } = await endedLink(t, [charge("a", "2027-01-02")]);
        // As the email filer leaves it: the transfer stands for the report, which has no row of its own.
        await t.run(async (ctx) => {
            await ctx.db.insert("transfers", {
                ...envelope("move", userId),
                createdBy: null,
                date: at("2027-01-02T15:00:00Z"),
                dateCreated: 0,
                day: 0,
                deviceId: "email",
                exchangeRate: 1,
                exchangeRateType: null,
                fromAccountId: "checking",
                fromAmount: 12.34,
                fromAmountUsd: 12.34,
                fromCurrency: "USD",
                month: 0,
                note: "",
                toAccountId: "cash",
                toAmount: 12.34,
                toAmountUsd: 12.34,
                toCurrency: "USD",
            });
            const row = (await ctx.db.query("transactions").first()) ?? fail("expected the filed row");
            await ctx.db.delete(row._id);
            const record = (await ctx.db.query("bankEntries").first()) ?? fail("expected the bank record");
            await ctx.db.patch(record._id, {
                origin: "linked",
                pairedDate: at("2027-01-02T15:00:00Z"),
                transferId: "move",
            });
        });
        if (isOld) {
            await forgetSides(t);
        }

        await save(t, userId);
        await pullPage(t, id, [charge("new_a", "2027-01-02", { description: text })]);

        await expect(live(t)).resolves.toStrictEqual([]);
        await expect(bankRecord(t, userId, "bank:plaid:new_a")).resolves.toMatchObject({ transferId: "move" });
    });

    it("settles the charges the ended link left pending: posted, posted for more, or dropped", async () => {
        const t = setup();
        const pending = { status: "pending" } as const;
        const { id, userId } = await endedLink(t, [
            charge("early", "2026-12-20", { description: "Rent" }),
            charge("posted", "2026-12-28", pending),
            charge("tipped", "2026-12-29", { ...pending, amountMinor: -5000, description: "Diner" }),
            charge("hold", "2026-12-30", { ...pending, amountMinor: -100, description: "Gas hold" }),
            charge("open", "2026-12-31", { ...pending, description: "Hotel" }),
        ]);
        await editRow(t, userId, "posted", { categoryId: "salary" });
        await save(t, userId);
        const page = [
            charge("new_early", "2026-12-20", { description: "Rent" }),
            charge("new_posted", "2026-12-31", { description: "COFFEE" }),
            charge("new_tipped", "2026-12-29", { amountMinor: -6000, description: "Diner" }),
            charge("new_open", "2026-12-31", { ...pending, description: "Hotel" }),
        ];

        await pullPage(t, id, page, false);
        await expect(live(t)).resolves.toHaveLength(5);
        await pullPage(t, id, page);

        await expect(live(t)).resolves.toStrictEqual([
            "2026-12-20 Rent -12.34",
            "2026-12-29 Diner -60",
            "2026-12-31 COFFEE -12.34",
            "2026-12-31 Hotel -12.34",
        ]);
        await expect(storedEntry(t, userId, await localIdOf(userId, "bank:plaid:posted"))).resolves.toMatchObject({
            categoryId: "salary",
        });
    });

    it("keeps a pending charge from before the new link's history begins", async () => {
        const t = setup();
        const { id, userId } = await endedLink(t, [charge("p", "2026-06-01", { status: "pending" })]);
        await save(t, userId);

        await pullPage(t, id, [charge("new", "2026-12-20", { description: "Lunch" })]);

        await expect(live(t)).resolves.toStrictEqual(["2026-06-01 Coffee -12.34", "2026-12-20 Lunch -12.34"]);
    });

    it("files a real charge that matches one the bank had voided", async () => {
        const t = setup();
        const { id, userId } = await endedLink(t, [charge("a", "2027-01-02")]);
        await t.run(async (ctx) => {
            const record = (await ctx.db.query("bankEntries").first()) ?? fail("expected the bank record");
            await ctx.db.patch(record._id, { status: "void" });
        });
        await editRow(t, userId, "a", { deletedAt: NOW });
        await forgetSides(t);
        await save(t, userId);

        await pullPage(t, id, [charge("new_a", "2027-01-02")]);

        await expect(live(t)).resolves.toStrictEqual(["2027-01-02 Coffee -12.34"]);
    });

    it("files a charge that looks like an old one once the history is whole", async () => {
        const t = setup();
        const { id, userId } = await endedLink(t, [charge("gone", "2027-01-02")]);
        await save(t, userId);
        await pullPage(t, id, [charge("new", "2027-01-01", { description: "Lunch" })]);

        await pullPage(t, id, [charge("late", "2027-01-02")]);

        await expect(live(t)).resolves.toHaveLength(3);
    });

    it("continues again when the second link ends too", async () => {
        const t = setup();
        const { id, userId } = await endedLink(t, [charge("a", "2027-01-02")]);
        await save(t, userId);
        await pullPage(t, id, [charge("new_a", "2027-01-02"), charge("new_b", "2027-01-03")]);
        await t.run((ctx) => ctx.db.patch(id, { status: "disconnected" }));
        vi.setSystemTime(NOW + 60_000);

        await save(t, userId, [fresh({ id: "acct_third" })]);
        await pullPage(t, id, [charge("third_a", "2027-01-02"), charge("third_b", "2027-01-03")]);

        await expect(live(t)).resolves.toHaveLength(2);
    });

    it.each<[string, Partial<BankRow>, BankAccount[]]>([
        ["is still active", { filesInto: null, status: "active" }, [fresh()]],
        ["only needs a new sign in", { filesInto: null, status: "relink" }, [fresh()]],
        ["is at another bank", { institution: "Citi" }, [fresh()]],
        ["is another kind", { kind: "credit" }, [fresh()]],
        ["has other digits", { last4: "1111" }, [fresh()]],
        ["reports no digits", { last4: null }, [fresh({ last4: null })]],
        ["came from another provider", { provider: "stripe" }, [fresh()]],
        ["is provably another account", { persistentId: "p_other" }, [fresh({ persistentId: "p_new" })]],
        ["matches two of the linked accounts", {}, [fresh(), fresh({ id: "acct_twin", name: "Savings" })]],
    ])("leaves an ended row alone when it %s", async (_, overrides, accounts) => {
        const t = setup();
        const { id, userId } = await endedLink(t);
        await t.run((ctx) => ctx.db.patch(id, { status: "disconnected", ...overrides }));
        const before = await t.run((ctx) => ctx.db.get(id));

        const saved = await save(t, userId, accounts);

        expect(saved.kind === "saved" && saved.added).toHaveLength(accounts.length);
        await expect(t.run((ctx) => ctx.db.get(id))).resolves.toStrictEqual(before);
    });

    it("does not guess between two known accounts, even when only one has ended", async () => {
        for (const status of ["active", "disconnected"] as const) {
            const t = setup();
            const { id, userId } = await endedLink(t);
            await insertBank(t, userId, {
                ...LINKED,
                accountId: "acct_2",
                filesInto: "cash",
                provider: "plaid",
                status,
            });

            const saved = await save(t, userId);

            expect(saved.kind === "saved" && saved.added).toHaveLength(1);
            await expect(t.run((ctx) => ctx.db.get(id))).resolves.toMatchObject({ accountId: "acct_1" });
        }
    });

    it("never continues another person's row", async () => {
        const t = setup();
        const { id } = await endedLink(t);
        const other = await seedAuthUser(t);
        await seedLedger(t, other.userId);

        const saved = await save(t, other.userId);

        expect(saved.kind === "saved" && saved.added).toHaveLength(1);
        await expect(t.run((ctx) => ctx.db.get(id))).resolves.toMatchObject({ accountId: "acct_1" });
    });

    it("starts a new ledger account when another live feed already files into the old one", async () => {
        const t = setup();
        const { id, userId } = await endedLink(t);
        await insertBank(t, userId, { accountId: "fca_1", provider: "stripe" });

        await save(t, userId);

        await expect(t.run((ctx) => ctx.db.get(id))).resolves.toMatchObject({ accountId: "acct_1" });
        await expect(t.run((ctx) => ctx.db.query("accounts").collect())).resolves.toHaveLength(3);
    });

    it("tells accounts with the same digits apart by the bank's persistent id", async () => {
        const t = setup();
        const { id, userId } = await endedLink(t, [], { persistentId: "p_checking" });
        const savings = await insertBank(t, userId, {
            ...LINKED,
            accountId: "acct_2",
            filesInto: "cash",
            persistentId: "p_savings",
            provider: "plaid",
            status: "disconnected",
        });

        await save(t, userId, [
            fresh({ id: "new_savings", persistentId: "p_savings" }),
            fresh({ id: "new_checking", persistentId: "p_checking" }),
        ]);

        await expect(t.run((ctx) => ctx.db.get(id))).resolves.toMatchObject({ accountId: "new_checking" });
        await expect(t.run((ctx) => ctx.db.get(savings))).resolves.toMatchObject({ accountId: "new_savings" });
    });

    it("sets an opening balance the ended link never got to, and never moves one it did", async () => {
        for (const anchoredAt of [undefined, NOW - DAY_MS]) {
            const t = setup();
            const { id, userId } = await endedLink(t, [charge("a", "2027-01-02")]);
            const opened = await localIdOf(userId, "bank-account:plaid:acct_1");
            const initialBalance = anchoredAt === undefined ? 0 : 50;
            await t.run(async (ctx) => {
                await ctx.db.insert("accounts", accountRow(userId, opened, { initialBalance }));
                await ctx.db.patch(id, { anchoredAt, filesInto: opened });
            });
            // The bank's balance counted a purchase, whatever the user calls it.
            await editRow(t, userId, "a", { income: true });

            await save(t, userId, [
                fresh({ balance: { asOf: NOW, currency: "USD", currentMinor: 10_000 }, balances: true }),
            ]);
            await pullPage(t, id, [charge("new_a", "2027-01-02"), charge("new_b", "2027-01-03")]);

            const account = await t.run((ctx) =>
                ctx.db
                    .query("accounts")
                    .withIndex("by_user_and_localId", (q) => q.eq("userId", userId).eq("localId", opened))
                    .unique()
            );
            expect(account?.initialBalance).toBe(anchoredAt === undefined ? 124.68 : 50);
        }
    });

    it("ignores the ended link's last answers once the account is replaced", async () => {
        const t = setup();
        const { id, userId } = await endedLink(t);
        const stale = await claimLease(t, id);
        await save(t, userId);

        await expect(file(t, id, stale, [charge("late", "2027-01-02")])).resolves.toBeFalsy();
        await t.mutation(internal.banking.setStatus, {
            accountId: "acct_1",
            id,
            linkSeq: 0,
            status: "disconnected",
        });
        await t.mutation(internal.banking.saveAccountState, {
            accountId: "acct_1",
            balance: { asOf: NOW, currency: "USD", currentMinor: 1 },
            balances: true,
            id,
            linkSeq: 0,
            status: "active",
        });

        await expect(live(t)).resolves.toStrictEqual([]);
        await expect(t.run((ctx) => ctx.db.get(id))).resolves.toMatchObject({ balance: null, status: "active" });
    });

    it("keeps the new link when an unlink of the ended one finishes after it", async () => {
        const t = setup();
        const { id, owner, userId } = await endedLink(t, [charge("a", "2027-01-02")]);
        const restore = overrideProvider("plaid", {
            disconnect: () => Effect.promise(() => save(t, userId)).pipe(Effect.asVoid),
        });
        try {
            await expect(authenticatedAs(t, owner).action(api.banking.unlink, { id })).resolves.toBeFalsy();
        } finally {
            restore();
        }

        await expect(t.run((ctx) => ctx.db.get(id))).resolves.toMatchObject({ accountId: "acct_new" });
        await expect(bankRecord(t, userId, "bank:plaid:a")).resolves.not.toBeNull();
    });

    it("keeps an account linked again under its own id while the unlink was still running", async () => {
        const t = setup();
        const { id, owner, userId } = await endedLink(t, [charge("a", "2027-01-02")]);
        await t.run((ctx) => ctx.db.patch(id, { status: "active" }));
        const late = { accountId: "acct_1", id, linkSeq: 0 };
        const restore = overrideProvider("plaid", {
            disconnect: () => Effect.promise(() => save(t, userId, [fresh({ id: "acct_1" })])).pipe(Effect.asVoid),
        });
        try {
            await expect(authenticatedAs(t, owner).action(api.banking.unlink, { id })).resolves.toBeFalsy();
        } finally {
            restore();
        }

        // The same, when the new link lands just before the unlink's first step.
        await expect(t.mutation(internal.banking.detachAccount, late)).resolves.toBeNull();
        await expect(bankRows(t)).resolves.toMatchObject([{ _id: id, status: "active" }]);
        await expect(bankRecord(t, userId, "bank:plaid:a")).resolves.not.toBeNull();
    });

    it("does not end a connection a live account shares when the unlinked row was just replaced", async () => {
        const t = setup();
        const { id, userId } = await endedLink(t);
        await insertBank(t, userId, {
            accountId: "acct_2",
            connection: "item_old",
            filesInto: "cash",
            provider: "plaid",
        });
        await save(t, userId);

        // What an unlink that read the ended row asks next; only `true` ends the connection at the provider.
        await expect(t.mutation(internal.banking.detachAccount, { accountId: "acct_1", id })).resolves.toBeNull();
        await expect(bankRows(t)).resolves.toHaveLength(2);
    });

    it.each([false, true])(
        "ends the replaced connection unless another account holds it (held: %s)",
        async (isHeld) => {
            const t = setup();
            workpoolTest.register(t, "bankSyncPool");
            const { id, userId } = await endedLink(t);
            const grant = await sealedGrant(t, "access-old");
            await t.run((ctx) => ctx.db.patch(id, { grant }));
            if (isHeld) {
                await insertBank(t, userId, {
                    accountId: "acct_2",
                    connection: "item_old",
                    filesInto: "cash",
                    grant,
                    provider: "plaid",
                });
            }
            const calls: BankAccountRef[] = [];
            const restore = overrideProvider("plaid", {
                // The first try fails: the row no longer has this credential, so nothing else would end it.
                disconnect: (ref) => {
                    calls.push(ref);
                    return calls.length > 1
                        ? Effect.void
                        : Effect.fail(
                              new BankingError({ operation: "disconnect", provider: "plaid", reason: "transport" })
                          );
                },
                transactions: () =>
                    Effect.fail(
                        new BankingError({ operation: "transactions", provider: "plaid", reason: "transport" })
                    ),
            });
            try {
                await save(t, userId, [fresh()], "access-new");
                await t.finishAllScheduledFunctions(vi.runAllTimers);
            } finally {
                restore();
            }

            const old = { grant: "access-old", id: "acct_1" };
            expect(calls).toStrictEqual(isHeld ? [] : [old, old]);
        }
    );

    describe("once the plan ended", () => {
        // 12 months after the date the sweep wrote, which trails the faked clock by some milliseconds.
        const yearAfterLapse = async (t: TestClient) => {
            const [row] = await bankRows(t);
            const date = new Date(row?.lapsedAt ?? fail("expected a lapsed account"));
            return date.setUTCFullYear(date.getUTCFullYear() + 1);
        };

        // Without a key the sweep trusts the plan these tests store, instead of asking RevenueCat.
        beforeEach(() => {
            vi.stubEnv("REVENUECAT_SECRET_KEY", "");
        });

        const sweepPlan = async (t: TestClient, disconnect: BankingClient["disconnect"] = () => Effect.void) => {
            const calls: BankAccountRef[] = [];
            const restore = overrideProvider("plaid", {
                disconnect: (ref) => {
                    calls.push(ref);
                    return disconnect(ref);
                },
            });
            try {
                await t.action(internal.banking.sweep, { cursor: null });
            } finally {
                restore();
            }
            return calls;
        };

        const answerWith = (subscriber: RevenueCatSubscriber) => {
            vi.stubEnv("REVENUECAT_SECRET_KEY", "sk_revenuecat_test");
            vi.stubGlobal(
                "fetch",
                vi.fn(async () => Response.json({ subscriber }))
            );
        };

        const unreachable = () =>
            Effect.fail(new BankingError({ operation: "disconnect", provider: "plaid", reason: "transport" }));

        const unpaidLink = async (t: TestClient, txs: Tx[] = [], overrides: Partial<BankRow> = {}) => {
            const linked = await endedLink(t, txs);
            await revokePro(t, linked);
            const grant = await sealedGrant(t, "access-old");
            await t.run((ctx) => ctx.db.patch(linked.id, { grant, status: "active", ...overrides }));
            return linked;
        };

        const lapsedLink = async (t: TestClient, txs: Tx[] = []) => {
            const linked = await unpaidLink(t, txs);
            await sweepPlan(t);
            return linked;
        };

        const banksOf = async (t: TestClient, owner: Parameters<typeof authenticatedAs>[1]) => {
            const overview = await authenticatedAs(t, owner).query(api.banking.overviewV2, {});
            return { accounts: overview?.accounts.map(({ id }) => id), lapsed: overview?.lapsed };
        };

        const recordsOf = (t: TestClient) => t.run((ctx) => ctx.db.query("bankEntries").collect());

        it("repeats no charge and undoes no edit when the person pays and links the bank again", async () => {
            const t = setup();
            const days = ["2026-12-20", "2026-12-21", "2026-12-21", "2026-12-22"] as const;
            const { id, owner, userId } = await unpaidLink(
                t,
                days.map((day, index) => charge(`old_${index}`, day))
            );
            await editRow(t, userId, "old_0", { amount: 7, note: "Treat" });
            await editRow(t, userId, "old_3", { deletedAt: NOW });
            const stored = () => t.run((ctx) => ctx.db.query("transactions").collect());
            const before = await stored();

            await expect(sweepPlan(t)).resolves.toStrictEqual([{ grant: "access-old", id: "acct_1" }]);
            await grantPro(t, owner);
            await expect(save(t, userId)).resolves.toMatchObject({ added: [], kind: "saved" });
            const replay = days.map((day, index) => charge(`new_${index}`, day));
            await pullPage(t, id, replay);

            await expect(stored()).resolves.toStrictEqual(before);
            await expect(banksOf(t, owner)).resolves.toStrictEqual({ accounts: [id], lapsed: [] });
            await expect(t.run((ctx) => ctx.db.query("accounts").collect())).resolves.toHaveLength(2);

            await pullPage(t, id, [charge("later", "2027-01-05", { description: "Lunch" })]);
            await expect(storedEntry(t, userId, await localIdOf(userId, "bank:plaid:later"))).resolves.toMatchObject({
                accountId: "checking",
                note: "Lunch",
            });
        });

        it("repeats no charge when the provider gives the account its old id but the charges new ones", async () => {
            const t = setup();
            const { id, owner, userId } = await lapsedLink(t, [charge("a", "2027-01-02")]);
            await grantPro(t, owner);

            await save(t, userId, [fresh({ id: "acct_1" })]);
            await pullPage(t, id, [charge("new_a", "2027-01-02")]);

            await expect(live(t)).resolves.toStrictEqual(["2027-01-02 Coffee -12.34"]);
            await expect(banksOf(t, owner)).resolves.toMatchObject({ accounts: [id], lapsed: [] });
        });

        it("does not merge a lookalike into an account that came back under its own id", async () => {
            const t = setup();
            const { id, owner, userId } = await lapsedLink(t);
            await grantPro(t, owner);

            await save(t, userId, [fresh({ id: "acct_1", last4: null }), fresh()]);

            await expect(bankRows(t)).resolves.toMatchObject([
                { _id: id, accountId: "acct_1" },
                { accountId: "acct_new" },
            ]);
        });

        it.each([
            { accountId: "acct_1", endsAgain: false },
            { accountId: "acct_1", endsAgain: true },
            { accountId: "acct_new", endsAgain: false },
        ])(
            "continues on a new link that lands during the disconnect, with its key (%o)",
            async ({ accountId, endsAgain }) => {
                const t = setup();
                workpoolTest.register(t, "bankSyncPool");
                const { id, owner, userId } = await unpaidLink(t, [charge("a", "2027-01-02")]);

                await sweepPlan(t, () =>
                    Effect.promise(async () => {
                        await grantPro(t, owner);
                        await save(t, userId, [fresh({ id: accountId })], "access-new");
                        if (endsAgain) {
                            await revokePro(t, owner);
                        }
                    })
                );
                await pullPage(t, id, [charge("new_a", "2027-01-02")]);

                const linked = { _id: id, accountId, connection: "item_new", grant: expect.any(String) };
                await expect(bankRows(t)).resolves.toMatchObject([{ ...linked, status: "active" }]);
                await expect(live(t)).resolves.toStrictEqual(["2027-01-02 Coffee -12.34"]);
                // The next day's sweep ends it only if the plan is gone again.
                await expect(sweepPlan(t)).resolves.toHaveLength(endsAgain ? 1 : 0);
            }
        );

        it("asks Stripe again about an account linked anew while its old link was being ended", async () => {
            configureStripe();
            const t = setup();
            const { id, owner, userId } = await unpaidLink(t, [], {
                connection: "acct_1",
                grant: undefined,
                provider: "stripe",
            });
            const again = fresh({ connection: "acct_1", id: "acct_1" });
            const restore = overrideProvider("stripe", {
                account: () => Effect.succeed({ ...again, status: "disconnected" }),
                disconnect: () =>
                    Effect.promise(async () => {
                        await grantPro(t, owner);
                        await save(t, userId, [again], null, "stripe");
                    }),
                transactions: () =>
                    Effect.fail(
                        new BankingError({ operation: "transactions", provider: "stripe", reason: "transport" })
                    ),
            });
            try {
                await t.action(internal.banking.sweep, { cursor: null });
                await expect(bankRows(t)).resolves.toMatchObject([{ _id: id, connection: "acct_1", status: "active" }]);
                await t.finishAllScheduledFunctions(vi.runAllTimers);
            } finally {
                restore();
            }

            await expect(bankRows(t)).resolves.toMatchObject([{ _id: id, status: "disconnected" }]);
        });

        it("does not stop a new link on a late answer about the old one under the same account id", async () => {
            const t = setup();
            const { id, owner, userId } = await lapsedLink(t);
            await grantPro(t, owner);
            await save(t, userId, [fresh({ id: "acct_1" })]);
            await pullPage(t, id, [charge("a", "2027-01-02")]);

            const late = { accountId: "acct_1", id, linkSeq: 0, status: "disconnected" } as const;
            await t.mutation(internal.banking.setStatus, late);
            await t.mutation(internal.banking.saveAccountState, { ...late, balance: null, balances: false });

            await expect(bankRows(t)).resolves.toMatchObject([{ _id: id, status: "active" }]);
        });

        it("lets no repair reopen an account on a sign-in that is being ended", async () => {
            const t = setup();
            const { owner, userId } = await unpaidLink(t);
            const twin = await insertBank(t, userId, {
                accountId: "acct_2",
                connection: "item_old",
                filesInto: "cash",
                grant: await sealedGrant(t, "access-old"),
                provider: "plaid",
                status: "relink",
            });

            await sweepPlan(t, () =>
                Effect.promise(async () => {
                    await grantPro(t, owner);
                    await t.mutation(internal.banking.saveAccounts, {
                        accounts: [fresh({ connection: "item_old", id: "acct_2" })],
                        grant: "access-old",
                        provider: "plaid",
                        repair: true,
                        userId,
                    });
                })
            );

            const row = await t.run((ctx) => ctx.db.get(twin));
            expect(row).toMatchObject({ lapsedAt: expect.any(Number), status: "disconnected" });
            expect(row).not.toHaveProperty("grant");
        });

        it("keeps a new link's key when a repair of the old sign-in finishes late", async () => {
            const t = setup();
            const { id, owner, userId } = await lapsedLink(t);
            await grantPro(t, owner);
            await save(t, userId, [fresh({ id: "acct_1" })], "access-new");
            const before = await bankRows(t);

            await t.mutation(internal.banking.saveAccounts, {
                accounts: [fresh({ connection: "item_old", id: "acct_1" })],
                grant: "access-old",
                provider: "plaid",
                repair: true,
                userId,
            });

            expect(before).toMatchObject([{ _id: id, connection: "item_new" }]);
            await expect(bankRows(t)).resolves.toStrictEqual(before);
        });

        it("does not reopen on a repair that began before the plan ended", async () => {
            const t = setup();
            const { userId } = await lapsedLink(t);
            const before = await bankRows(t);

            await t.mutation(internal.banking.saveAccounts, {
                accounts: [fresh({ connection: "item_old", id: "acct_1" })],
                grant: "access-old",
                provider: "plaid",
                repair: true,
                userId,
            });

            await expect(bankRows(t)).resolves.toStrictEqual(before);
        });

        it("ends a sign-in two accounts share with one call, and keeps both", async () => {
            const t = setup();
            const { id, userId } = await unpaidLink(t);
            const grant = await sealedGrant(t, "access-old");
            const twin = await insertBank(t, userId, {
                accountId: "acct_2",
                connection: "item_old",
                filesInto: "cash",
                grant,
                provider: "plaid",
            });

            await expect(sweepPlan(t)).resolves.toHaveLength(1);

            const rows = await bankRows(t);
            expect(rows.map(({ _id, lapsedAt, status }) => ({ _id, lapsedAt, status }))).toStrictEqual([
                { _id: id, lapsedAt: expect.any(Number), status: "disconnected" },
                { _id: twin, lapsedAt: expect.any(Number), status: "disconnected" },
            ]);
            // The policy gives the key up with the plan.
            expect(rows.some((row) => "grant" in row)).toBeFalsy();
        });

        it("keeps the key and asks again, whatever the plan, until the provider confirms the end", async () => {
            const t = setup();
            const { id, owner } = await unpaidLink(t);

            await sweepPlan(t, unreachable);
            await expect(bankRows(t)).resolves.toMatchObject([
                { _id: id, grant: expect.any(String), lapsedAt: expect.any(Number), status: "disconnected" },
            ]);
            await grantPro(t, owner);
            await expect(sweepPlan(t)).resolves.toHaveLength(1);

            const [row] = await bankRows(t);
            expect(row).not.toHaveProperty("grant");
            await expect(sweepPlan(t)).resolves.toStrictEqual([]);
        });

        it("reaches the next account when one key no longer opens", async () => {
            const t = setup();
            const { userId } = await unpaidLink(t, [], { grant: "not-a-sealed-grant" });
            const next = await insertBank(t, userId, {
                accountId: "acct_2",
                connection: "item_2",
                grant: await sealedGrant(t, "access-2"),
                provider: "plaid",
            });

            await expect(sweepPlan(t)).resolves.toStrictEqual([{ grant: "access-2", id: "acct_2" }]);
            await expect(t.run((ctx) => ctx.db.get(next))).resolves.toMatchObject({
                lapsedAt: expect.any(Number),
            });
        });

        it.each([true, false])(
            "gives an account the bank ended first its 12 months too (still billed: %s)",
            async (hasKey) => {
                const t = setup();
                const { id, owner } = await unpaidLink(t, [], { status: "disconnected" });
                if (!hasKey) {
                    await t.run((ctx) => ctx.db.patch(id, { grant: undefined }));
                }

                await expect(sweepPlan(t)).resolves.toHaveLength(hasKey ? 1 : 0);

                await expect(banksOf(t, owner)).resolves.toMatchObject({
                    accounts: [],
                    lapsed: [{ deletesAt: await yearAfterLapse(t) }],
                });
            }
        );

        it("stays ended when an answer already on its way says the account is active", async () => {
            const t = setup();
            const { id } = await unpaidLink(t);
            const stale = await claimLease(t, id);
            await sweepPlan(t);
            const before = await bankRows(t);

            await t.mutation(internal.banking.saveAccountState, {
                accountId: "acct_1",
                balance: { asOf: NOW, currency: "USD", currentMinor: 1 },
                balances: true,
                id,
                linkSeq: 0,
                status: "active",
            });
            await t.mutation(internal.banking.setStatus, {
                accountId: "acct_1",
                id,
                linkSeq: 0,
                status: "relink",
            });
            await expect(file(t, id, stale, [charge("late", "2027-01-02")])).resolves.toBeFalsy();
            await expect(t.mutation(internal.banking.claimPull, { id })).resolves.toBeNull();

            await expect(bankRows(t)).resolves.toStrictEqual(before);
            await expect(live(t)).resolves.toStrictEqual([]);
        });

        it("deletes the account and every record 12 months on, not before, and keeps the entries", async () => {
            const t = setup();
            const { id, userId } = await lapsedLink(t, [charge("a", "2027-01-02")]);
            await t.run(async (ctx) => {
                for (let n = 0; n < PURGE_BATCH; n += 1) {
                    await ctx.db.insert("bankEntries", {
                        amount: 1,
                        bankAccountId: id,
                        date: NOW,
                        key: `bank:plaid:extra_${n}`,
                        localId: `extra-${n}`,
                        note: "Extra",
                        origin: "filed",
                        status: "posted",
                        userId,
                        written: { amount: 1, date: NOW, note: "Extra" },
                    });
                }
            });

            const due = await yearAfterLapse(t);
            vi.setSystemTime(due - 60_000);
            await sweepPlan(t);
            await expect(recordsOf(t)).resolves.toHaveLength(PURGE_BATCH + 1);

            vi.setSystemTime(due);
            await expect(sweepPlan(t)).resolves.toStrictEqual([]);
            await t.finishAllScheduledFunctions(vi.runAllTimers);

            await expect(bankRows(t)).resolves.toStrictEqual([]);
            await expect(recordsOf(t)).resolves.toStrictEqual([]);
            await expect(live(t)).resolves.toStrictEqual(["2027-01-02 Coffee -12.34"]);
        });

        it("never runs the 12 months out on someone who pays, and starts them over at the next lapse", async () => {
            const t = setup();
            const { id, owner } = await lapsedLink(t);
            await grantPro(t, owner);
            // Before the sweep sees the plan is back, the date is already not promised.
            await expect(banksOf(t, owner)).resolves.toMatchObject({ lapsed: [{ deletesAt: null, id }] });
            const due = await yearAfterLapse(t);
            vi.setSystemTime(due);
            await sweepPlan(t);
            await expect(bankRows(t)).resolves.toMatchObject([{ _id: id, lapsedAt: null }]);

            await revokePro(t, owner);
            await sweepPlan(t);

            const [row] = await bankRows(t);
            expect(row?.lapsedAt).toBeGreaterThanOrEqual(due);
        });

        it.each([
            { ended: "a plan with bank sync", isRestarted: true, product: "com.tryoutlayr.app.pro.monthly" },
            { ended: "a plan without it", isRestarted: false, product: "com.tryoutlayr.app.pro.v2.monthly" },
        ])("counts from the end of $ended that came and went between two sweeps: $isRestarted", async (plan) => {
            vi.stubEnv("BANKING_ENTITLEMENT", "true");
            const t = setup();
            await lapsedLink(t);
            const due = await yearAfterLapse(t);
            const endedAt = due - 30 * DAY_MS;
            const pro = {
                expires_date: new Date(endedAt).toISOString(),
                product_identifier: plan.product,
                purchase_date: new Date(endedAt - DAY_MS).toISOString(),
            };
            answerWith({ entitlements: { pro } });
            vi.setSystemTime(due + DAY_MS);

            await sweepPlan(t);

            const rows = await bankRows(t);
            expect(rows.map(({ lapsedAt }) => lapsedAt)).toStrictEqual(plan.isRestarted ? [endedAt] : []);
        });

        it("moves the promised date the day after a plan that came and went unseen", async () => {
            const t = setup();
            const { owner } = await lapsedLink(t);
            vi.setSystemTime(Date.now() + 90 * DAY_MS);
            await grantPro(t, owner);
            await revokePro(t, owner);
            const since = Date.now() - DAY_MS;

            await sweepPlan(t);

            const [row] = await bankRows(t);
            expect(row?.lapsedAt).toBeGreaterThan(since);
        });

        it("counts from the end of a plan with bank sync that a lower plan replaced", async () => {
            vi.stubEnv("BANKING_ENTITLEMENT", "true");
            const t = setup();
            await lapsedLink(t);
            const due = await yearAfterLapse(t);
            const endedAt = due - 10 * DAY_MS;
            const plan = (product: string, expiresAt: number) => ({
                expires_date: new Date(expiresAt).toISOString(),
                is_sandbox: false,
                period_type: "normal",
                product_identifier: product,
                purchase_date: new Date(endedAt - DAY_MS).toISOString(),
                store: "app_store",
            });
            const lower = plan("com.tryoutlayr.app.pro.v2.monthly", due + 20 * DAY_MS);
            answerWith({
                entitlements: { pro: lower },
                subscriptions: {
                    "com.tryoutlayr.app.pro.monthly": plan("com.tryoutlayr.app.pro.monthly", endedAt),
                    "com.tryoutlayr.app.pro.v2.monthly": lower,
                },
            });
            vi.setSystemTime(due + DAY_MS);

            await sweepPlan(t);

            await expect(bankRows(t)).resolves.toMatchObject([{ lapsedAt: endedAt }]);
        });

        it("starts the clock when RevenueCat revokes a plan the mirror still held", async () => {
            const t = setup();
            const { owner } = await lapsedLink(t);
            vi.setSystemTime(Date.now() + 90 * DAY_MS);
            await grantPro(t, owner);
            // The sweep stops the clock, and the webhook about the later revocation never arrives.
            await sweepPlan(t);
            const since = Date.now();
            answerWith({ entitlements: {} });

            await sweepPlan(t);

            const [row] = await bankRows(t);
            expect(row?.lapsedAt).toBeGreaterThanOrEqual(since);
        });

        it("counts from the day a plan was lost early, not from the expiry it was sold with", async () => {
            const t = setup();
            const { owner, userId } = await lapsedLink(t);
            vi.setSystemTime(Date.now() + 30 * DAY_MS);
            await grantPro(t, owner, new Date(Date.now() + 365 * DAY_MS).toISOString());
            const lostAt = Date.now();
            await t.run((ctx) =>
                ctx.runMutation(components.revenuecat.webhooks.process, {
                    event: { environment: "PRODUCTION", id: "evt_transfer", type: "TRANSFER" },
                    payload: {
                        environment: "PRODUCTION",
                        event_timestamp_ms: lostAt,
                        id: "evt_transfer",
                        store: "APP_STORE",
                        transferred_from: [userId],
                        transferred_to: ["someone_else"],
                        type: "TRANSFER",
                    },
                })
            );
            vi.setSystemTime(lostAt + DAY_MS);

            await sweepPlan(t);

            const [row] = await bankRows(t);
            expect(row?.lapsedAt).toBeGreaterThanOrEqual(lostAt);
            expect(row?.lapsedAt).toBeLessThanOrEqual(lostAt + DAY_MS);

            // Past the day it would have run out, had it not been lost.
            vi.setSystemTime(lostAt + 366 * DAY_MS);
            await sweepPlan(t);
            await expect(bankRows(t)).resolves.toStrictEqual([]);
        });

        it.each(["linked", "lapsed"])(
            "leaves a %s account alone when a payment lands while RevenueCat is still answering",
            async (state) => {
                const t = setup();
                const { owner } = await (state === "linked" ? unpaidLink(t) : lapsedLink(t));
                const before = await bankRows(t);
                vi.stubEnv("REVENUECAT_SECRET_KEY", "sk_revenuecat_test");
                vi.stubGlobal(
                    "fetch",
                    vi.fn(async () => {
                        await grantPro(t, owner);
                        return Response.json({ subscriber: { entitlements: {} } });
                    })
                );
                if (state === "lapsed") {
                    vi.setSystemTime((await yearAfterLapse(t)) + DAY_MS);
                }

                await expect(sweepPlan(t)).resolves.toStrictEqual([]);

                await expect(bankRows(t)).resolves.toStrictEqual(before);
            }
        );

        it("deletes the records once RevenueCat confirms the plan is over", async () => {
            const t = setup();
            await lapsedLink(t);
            vi.stubEnv("REVENUECAT_SECRET_KEY", "sk_revenuecat_test");
            vi.stubGlobal(
                "fetch",
                vi.fn(async () => Response.json({ subscriber: { entitlements: {} } }))
            );
            vi.setSystemTime((await yearAfterLapse(t)) + DAY_MS);

            await sweepPlan(t);

            await expect(bankRows(t)).resolves.toStrictEqual([]);
        });

        it("deletes nothing while RevenueCat does not answer", async () => {
            const t = setup();
            const { id } = await lapsedLink(t);
            vi.stubEnv("REVENUECAT_SECRET_KEY", "sk_revenuecat_test");
            vi.stubGlobal(
                "fetch",
                vi.fn(async () => new Response(null, { status: 503 }))
            );
            vi.setSystemTime((await yearAfterLapse(t)) + DAY_MS);

            await sweepPlan(t);

            await expect(bankRows(t)).resolves.toMatchObject([{ _id: id }]);
        });

        it("shows the account apart from linked ones, and unlink erases it without the provider", async () => {
            const t = setup();
            const { id, owner } = await lapsedLink(t, [charge("a", "2027-01-02")]);

            const deletesAt = await yearAfterLapse(t);
            await expect(banksOf(t, owner)).resolves.toStrictEqual({
                accounts: [],
                lapsed: [{ deletesAt, id, institution: "Chase", kind: "cash", last4: "4242", name: "Checking" }],
            });
            const stranger = await seedAuthUser(t);
            await expect(authenticatedAs(t, stranger).action(api.banking.unlink, { id })).resolves.toBeFalsy();
            // Plaid's own client, which refuses a call without a key.
            await expect(authenticatedAs(t, owner).action(api.banking.unlink, { id })).resolves.toBeTruthy();

            await expect(banksOf(t, owner)).resolves.toStrictEqual({ accounts: [], lapsed: [] });
            await expect(recordsOf(t)).resolves.toStrictEqual([]);
            await expect(live(t)).resolves.toHaveLength(1);
        });

        it("deletes a kept account when asked to delete only those", async () => {
            const t = setup();
            const { id, owner } = await lapsedLink(t, [charge("a", "2027-01-02")]);

            const unlinked = authenticatedAs(t, owner).action(api.banking.unlink, { id, onlyIfLapsed: true });

            await expect(unlinked).resolves.toBeTruthy();
            await expect(bankRows(t)).resolves.toStrictEqual([]);
            await expect(recordsOf(t)).resolves.toStrictEqual([]);
        });

        it.each(["acct_1", "acct_new"])(
            "leaves an account linked again as %s alone when asked to delete only kept ones",
            async (accountId) => {
                const t = setup();
                const { id, owner, userId } = await lapsedLink(t, [charge("a", "2027-01-02")]);
                await grantPro(t, owner);
                await save(t, userId, [fresh({ id: accountId })], "access-new");
                const before = { banks: await bankRows(t), records: await recordsOf(t) };
                const ended: string[] = [];
                const restore = overrideProvider("plaid", {
                    disconnect: (ref) => {
                        ended.push(ref.id);
                        return Effect.void;
                    },
                });

                try {
                    await expect(
                        authenticatedAs(t, owner).action(api.banking.unlink, { id, onlyIfLapsed: true })
                    ).rejects.toMatchObject({ data: { code: "BANK_LINKED_AGAIN" } });
                } finally {
                    restore();
                }
                // What an unlink that read the kept account before the new link asks next.
                await expect(
                    t.mutation(internal.banking.detachAccount, { accountId: "acct_1", id, onlyIfLapsed: true })
                ).resolves.toBeNull();

                expect(ended).toStrictEqual([]);
                await expect(bankRows(t)).resolves.toStrictEqual(before.banks);
                await expect(recordsOf(t)).resolves.toStrictEqual(before.records);
            }
        );

        it.each(["unlinked", "due"])(
            "deletes an account that is %s at once, and keeps asking the provider to end it",
            async (state) => {
                const t = setup();
                workpoolTest.register(t, "bankSyncPool");
                const { id, owner } = await unpaidLink(t);
                await sweepPlan(t, unreachable);
                let asked = 0;
                const restore = overrideProvider("plaid", {
                    // The provider is down for longer than the pool's own three tries.
                    disconnect: () => {
                        asked += 1;
                        return asked < 6 ? unreachable() : Effect.void;
                    },
                });

                try {
                    if (state === "unlinked") {
                        await authenticatedAs(t, owner).action(api.banking.unlink, { id });
                    } else {
                        vi.setSystemTime((await yearAfterLapse(t)) + DAY_MS);
                        await t.action(internal.banking.sweep, { cursor: null });
                    }
                    await expect(bankRows(t)).resolves.toStrictEqual([]);
                    await t.finishAllScheduledFunctions(vi.runAllTimers);
                } finally {
                    restore();
                }

                expect(asked).toBe(6);
            }
        );

        it("tries the key of another account when one of a shared sign-in no longer opens", async () => {
            const t = setup();
            const { userId } = await unpaidLink(t);
            await insertBank(t, userId, {
                accountId: "acct_2",
                connection: "item_old",
                filesInto: "cash",
                grant: "not-a-sealed-grant",
                provider: "plaid",
            });

            await expect(sweepPlan(t)).resolves.toHaveLength(1);

            const rows = await bankRows(t);
            expect(rows.filter((row) => "grant" in row)).toStrictEqual([]);
        });

        it("does not end a new link that took an account over while an earlier one was being ended", async () => {
            configureStripe();
            const t = setup();
            const stripe = { grant: undefined, provider: "stripe" } as const;
            const { owner, userId } = await unpaidLink(t, [], { ...stripe, connection: "acct_1" });
            await insertBank(t, userId, { accountId: "acct_2", connection: "acct_2", filesInto: "cash", ...stripe });
            const ended: string[] = [];
            const restore = overrideProvider("stripe", {
                disconnect: ({ id }) =>
                    Effect.promise(async () => {
                        ended.push(id);
                        await grantPro(t, owner);
                        await save(t, userId, [fresh({ connection: "acct_2", id: "acct_2" })], null, "stripe");
                    }),
            });
            try {
                await t.action(internal.banking.sweep, { cursor: null });
            } finally {
                restore();
            }

            expect(ended).toStrictEqual(["acct_1"]);
        });

        it("hands account deletion the key only while the provider has yet to end the connection", async () => {
            const t = setup();
            const { userId } = await unpaidLink(t);

            await sweepPlan(t, unreachable);
            await expect(t.query(internal.banking.accountsOf, { userId })).resolves.toMatchObject([
                { accountId: "acct_1", grant: expect.any(String) },
            ]);
            await sweepPlan(t);

            await expect(t.query(internal.banking.accountsOf, { userId })).resolves.toStrictEqual([]);
        });

        it.each(["lapsed", "paid again"])(
            "does not block account deletion over the key it no longer has (%s)",
            async (plan) => {
                const t = setup();
                const { owner } = await lapsedLink(t, [charge("a", "2027-01-02")]);
                if (plan === "paid again") {
                    await grantPro(t, owner);
                    await sweepPlan(t);
                }
                vi.stubEnv("REVENUECAT_SECRET_KEY", "sk_revenuecat_test");
                vi.stubGlobal(
                    "fetch",
                    vi.fn(async () => Response.json({ deletion_errors: [] }))
                );

                const { resumeSecret } = await authenticatedAs(t, owner).mutation(api.accountDeletion.prepare, {});
                await t.mutation(api.accountDeletion.recordAppleRevocation, { resumeSecret });
                for (let step = 0; step < 20; step += 1) {
                    const status = await t.mutation(api.accountDeletion.advance, { resumeSecret });
                    if (status.phase === "purged") {
                        break;
                    }
                }
                await expect(t.action(api.accountDeletion.eraseBilling, { resumeSecret })).resolves.toMatchObject({
                    phase: "billingErased",
                });

                await expect(bankRows(t)).resolves.toStrictEqual([]);
                await expect(recordsOf(t)).resolves.toStrictEqual([]);
            }
        );
    });

    describe("after an unlink", () => {
        const LEDGER_NAME = "Checking ••4242";

        const unlinked = async (t: TestClient, txs: Tx[], ledgerName = LEDGER_NAME) => {
            const owner = await seedProUser(t);
            const { userId } = owner;
            await seedLedger(t, userId, {
                accounts: [accountRow(userId, "checking", { name: ledgerName }), accountRow(userId, "cash")],
            });
            const id = await insertBank(t, userId, { ...LINKED, connection: "item_old", provider: "plaid" });
            await file(t, id, await claimLease(t, id), txs);
            const restore = overrideProvider("plaid", { disconnect: () => Effect.void });
            try {
                await expect(authenticatedAs(t, owner).action(api.banking.unlink, { id })).resolves.toBeTruthy();
            } finally {
                restore();
            }
            await expect(t.run((ctx) => ctx.db.query("bankEntries").collect())).resolves.toStrictEqual([]);
            return { owner, userId };
        };

        const linkAgain = async (t: TestClient, userId: string) => {
            await expect(save(t, userId)).resolves.toMatchObject({ kind: "saved" });
            const rows = await bankRows(t);
            return rows.find((row) => row.accountId === "acct_new")?._id ?? fail("expected the new link");
        };

        const patchRow = (t: TestClient, id: Doc<"transactions">["_id"], patch: Partial<TxRow>) =>
            t.run((ctx) => ctx.db.patch(id, patch));

        const rowOf = async (t: TestClient, userId: string, oldId: string) =>
            (await storedEntry(t, userId, await localIdOf(userId, `bank:plaid:${oldId}`))) ??
            fail("expected the filed row");

        const loanFor = (userId: string, row: TxRow, localId: string, splitForId: string | null) => ({
            ...envelope(localId, userId),
            date: row.date,
            dateCreated: row.date,
            day: row.day,
            exchangeRate: 1,
            exchangeRateType: null,
            fromAccountId: "checking",
            fromAmount: 12.34,
            fromAmountUsd: 12.34,
            fromCurrency: "USD",
            month: row.month,
            note: row.note,
            splitForId,
            toAccountId: "ana",
            toAmount: 12.34,
            toAmountUsd: 12.34,
            toCurrency: "USD",
        });

        // Nothing is filed for these, but they fill a batch, so the coffees around them are settled apart.
        const fillers = (day: string) =>
            Array.from({ length: 100 }, (_, index) => charge(`filler_${index}`, day, { amountMinor: 0 }));

        it("adds nothing when the new link reports the same history", async () => {
            const t = setup();
            const { userId } = await unlinked(t, [
                charge("a", "2027-01-01"),
                charge("b", "2027-01-02", { amountMinor: 5000, description: "Salary" }),
                charge("c", "2027-01-03", { description: "ACME*Coffee" }),
                charge("d", "2027-01-03", { description: "ACME*Bakery" }),
            ]);
            const before = await t.run((ctx) => ctx.db.query("transactions").collect());
            const id = await linkAgain(t, userId);

            await pullPage(t, id, [
                charge("new_a", "2027-01-01"),
                charge("new_b", "2027-01-02", { amountMinor: 5000, description: "Salary" }),
                // The bank may reword it, and settle it a day later.
                charge("new_c", "2027-01-04"),
                charge("new_d", "2027-01-03", { description: "Bakery" }),
            ]);

            await expect(t.run((ctx) => ctx.db.query("transactions").collect())).resolves.toStrictEqual(before);
            await expect(bankRecord(t, userId, "bank:plaid:new_c")).resolves.toMatchObject({
                localId: await localIdOf(userId, "bank:plaid:c"),
            });
        });

        it("lets each entry stand for one charge", async () => {
            const t = setup();
            const { userId } = await unlinked(t, [charge("a", "2027-01-02"), charge("b", "2027-01-02")]);
            const id = await linkAgain(t, userId);

            await pullPage(t, id, [
                charge("new_a", "2027-01-02"),
                charge("new_b", "2027-01-02"),
                charge("new_c", "2027-01-02"),
            ]);

            await expect(live(t)).resolves.toHaveLength(3);
        });

        it.each([
            { between: [], name: "one batch" },
            { between: fillers("2027-01-02"), name: "two batches" },
        ])("settles same-day pairs first, so no entry is taken by the day beside it ($name)", async ({ between }) => {
            const t = setup();
            const { userId } = await unlinked(t, [
                charge("a", "2027-01-01"),
                charge("b", "2027-01-02"),
                charge("c", "2027-01-03"),
            ]);
            await editRow(t, userId, "b", { deletedAt: NOW });
            await editRow(t, userId, "c", { categoryId: "salary", deviceId: "phone" });
            const id = await linkAgain(t, userId);

            await pullPage(t, id, [
                charge("new_b", "2027-01-02"),
                charge("new_a", "2027-01-01"),
                ...between,
                charge("new_c", "2027-01-03"),
            ]);

            // The deleted one comes back, which the person can see.
            await expect(live(t)).resolves.toStrictEqual([
                "2027-01-01 Coffee -12.34",
                "2027-01-02 Coffee -12.34",
                "2027-01-03 Coffee -12.34",
            ]);
            await expect(bankRecord(t, userId, "bank:plaid:new_c")).resolves.toMatchObject({
                localId: await localIdOf(userId, "bank:plaid:c"),
            });
        });

        it("keeps a purchase made the day after an equal one across two batches", async () => {
            const t = setup();
            const { userId } = await unlinked(t, [charge("b", "2027-01-02")]);
            const id = await linkAgain(t, userId);

            await pullPage(t, id, [
                charge("before", "2027-01-01"),
                ...fillers("2027-01-01"),
                charge("new_b", "2027-01-02"),
            ]);

            await expect(live(t)).resolves.toStrictEqual(["2027-01-01 Coffee -12.34", "2027-01-02 Coffee -12.34"]);
            await expect(bankRecord(t, userId, "bank:plaid:new_b")).resolves.toMatchObject({
                localId: await localIdOf(userId, "bank:plaid:b"),
            });
        });

        it("matches nothing once the first history is whole", async () => {
            const t = setup();
            const { userId } = await unlinked(t, [charge("a", "2027-01-02"), charge("b", "2027-01-03")]);
            const id = await linkAgain(t, userId);
            await pullPage(t, id, []);

            await pullPage(t, id, [charge("same_day", "2027-01-02"), charge("next_day", "2027-01-04")]);

            await expect(live(t)).resolves.toHaveLength(4);
        });

        it.each<[string, Partial<Tx>, string]>([
            ["merchant", { description: "Bakery" }, "2027-01-02"],
            ["direction", { amountMinor: 1234 }, "2027-01-02"],
            ["currency", { currency: "EUR" }, "2027-01-02"],
            ["amount", { amountMinor: -1235 }, "2027-01-02"],
            ["day, by two", {}, "2027-01-04"],
        ])("files a charge that differs from the entry in %s", async (_, difference, day) => {
            const t = setup();
            const { userId } = await unlinked(t, [charge("a", "2027-01-02")]);
            const id = await linkAgain(t, userId);

            await pullPage(t, id, [charge("new", day, difference)]);

            await expect(live(t)).resolves.toHaveLength(2);
        });

        it.each<[string, (userId: string) => Partial<TxRow>]>([
            ["in another ledger account", () => ({ accountId: "cash" })],
            ["in no ledger account", () => ({ accountId: null })],
            ["that is the fee of another entry", () => ({ feeForId: "parent" })],
        ])("files a charge beside an entry %s", async (_, patchFor) => {
            const t = setup();
            const { userId } = await unlinked(t, [charge("a", "2027-01-02")]);
            await patchRow(t, (await rowOf(t, userId, "a"))._id, patchFor(userId));
            const id = await linkAgain(t, userId);

            await pullPage(t, id, [charge("new", "2027-01-02")]);

            await expect(live(t)).resolves.toHaveLength(2);
        });

        it("files a charge beside an entry another bank account has a record for", async () => {
            const t = setup();
            const { userId } = await unlinked(t, []);
            const other = await insertBank(t, userId, { accountId: "acct_other", filesInto: "checking" });
            await file(t, other, await claimLease(t, other), [charge("other", "2027-01-02")]);
            await t.run((ctx) => ctx.db.patch(other, { status: "disconnected" }));
            const id = await linkAgain(t, userId);

            await pullPage(t, id, [charge("new", "2027-01-02")]);

            await expect(live(t)).resolves.toHaveLength(2);
        });

        it("files a charge that only equals one person's share of a split entry", async () => {
            const t = setup();
            const { userId } = await unlinked(t, [charge("a", "2027-01-02", { amountMinor: -2468 })]);
            const row = await rowOf(t, userId, "a");
            await patchRow(t, row._id, { amount: 12.34, deviceId: "phone", updatedAt: NOW });
            await t.run((ctx) => ctx.db.insert("transfers", loanFor(userId, row, "loan", row.localId)));
            const id = await linkAgain(t, userId);

            await pullPage(t, id, [charge("new", "2027-01-02")]);

            await expect(live(t)).resolves.toHaveLength(2);
        });

        it("does not hide a charge behind an entry in a ledger account deleted meanwhile", async () => {
            const t = setup();
            const { userId } = await unlinked(t, [charge("a", "2027-01-02")]);
            const id = await linkAgain(t, userId);
            await t.run(async (ctx) => {
                const accounts = await ctx.db.query("accounts").collect();
                const checking = accounts.find((row) => row.localId === "checking") ?? fail("expected the account");
                await ctx.db.patch(checking._id, { deletedAt: NOW });
            });

            await pullPage(t, id, [charge("new", "2027-01-02")]);

            await expect(live(t)).resolves.toHaveLength(2);
        });

        it("holds back only the unsure charges of half a history, and ends like a whole one", async () => {
            const t = setup();
            const { userId } = await unlinked(t, [charge("a", "2027-01-01"), charge("c", "2027-01-04")]);
            const id = await linkAgain(t, userId);
            const half = [
                charge("new_b", "2027-01-02"),
                charge("new_c", "2027-01-04"),
                charge("lunch", "2027-01-02", { description: "Lunch" }),
            ];

            await pullPage(t, id, half, false);
            // The entry of Jan 1 may be this charge a day early, or one whose own report is still on its way.
            await expect(live(t)).resolves.toStrictEqual([
                "2027-01-01 Coffee -12.34",
                "2027-01-02 Lunch -12.34",
                "2027-01-04 Coffee -12.34",
            ]);
            const cursors = await pullPage(t, id, [charge("new_a", "2027-01-01"), ...half]);

            expect(cursors).toStrictEqual([null]);
            await expect(live(t)).resolves.toStrictEqual([
                "2027-01-01 Coffee -12.34",
                "2027-01-02 Coffee -12.34",
                "2027-01-02 Lunch -12.34",
                "2027-01-04 Coffee -12.34",
            ]);
        });

        // Hour by hour: running every timer at once would jump past the wait before the first pull ends.
        const passHours = async (t: TestClient, hours: number) => {
            vi.advanceTimersByTime(60_000);
            await t.finishInProgressScheduledFunctions();
            for (let hour = 0; hour < hours; hour += 1) {
                vi.advanceTimersByTime(60 * 60_000);
                await t.finishInProgressScheduledFunctions();
            }
        };

        it.each(["fails", "has nothing ready"])(
            "shows a charge held back after a day, even when the bank %s then",
            async (then) => {
                const t = setup();
                const { userId } = await unlinked(t, [charge("a", "2027-01-01")]);
                let pulls = 0;
                const restore = overrideProvider("plaid", {
                    transactions: () => {
                        pulls += 1;
                        if (pulls === 2 && then === "fails") {
                            return Effect.fail(
                                new BankingError({ operation: "transactions", provider: "plaid", reason: "transport" })
                            );
                        }
                        const isReady = pulls !== 2;
                        return Effect.succeed({
                            cursor: isReady ? Option.some("half") : Option.none(),
                            historyComplete: false,
                            refreshedAt: Option.some(NOW),
                            transactions: isReady ? [charge("new_b", "2027-01-02")] : [],
                        });
                    },
                });
                try {
                    await linkAgain(t, userId);
                    await passHours(t, 23);
                    await expect(live(t)).resolves.toStrictEqual(["2027-01-01 Coffee -12.34"]);
                    await passHours(t, 3);
                } finally {
                    restore();
                }

                await expect(live(t)).resolves.toStrictEqual(["2027-01-01 Coffee -12.34", "2027-01-02 Coffee -12.34"]);
            }
        );

        it("asks for the rest of a first history once an hour, whatever webhooks come, until it is whole", async () => {
            const t = setup();
            const { userId } = await unlinked(t, [charge("a", "2027-01-01")]);
            let pulls = 0;
            let isWhole = false;
            const restore = overrideProvider("plaid", {
                transactions: () => {
                    pulls += 1;
                    return Effect.succeed({
                        cursor: Option.some(isWhole ? "whole" : "half"),
                        historyComplete: isWhole,
                        refreshedAt: Option.some(NOW),
                        transactions: isWhole ? [charge("old", "2026-11-01")] : [charge("new_a", "2027-01-01")],
                    });
                },
            });
            const pullsIn = async (hours: number) => {
                const before = pulls;
                await passHours(t, hours);
                return pulls - before;
            };
            try {
                const id = await linkAgain(t, userId);
                // The link's own pull, the one after the wait, and its first retry.
                await expect(pullsIn(25)).resolves.toBe(3);
                for (let webhook = 0; webhook < 3; webhook += 1) {
                    await t.action(internal.banking.pull, { id });
                }
                await expect(pullsIn(4)).resolves.toBe(4);
                isWhole = true;
                await expect(pullsIn(20)).resolves.toBe(1);
            } finally {
                restore();
            }

            await expect(live(t)).resolves.toStrictEqual(["2026-11-01 Coffee -12.34", "2027-01-01 Coffee -12.34"]);
        });

        it("keeps asking after a repair when the bank wanted a new sign-in on that day", async () => {
            const t = setup();
            const { userId } = await unlinked(t, [charge("a", "2027-01-01")]);
            let pulls = 0;
            const restore = overrideProvider("plaid", {
                transactions: () => {
                    pulls += 1;
                    return pulls === 2
                        ? Effect.fail(
                              new BankingError({ operation: "transactions", provider: "plaid", reason: "relink" })
                          )
                        : Effect.succeed({
                              cursor: Option.some("half"),
                              historyComplete: false,
                              refreshedAt: Option.some(NOW),
                              transactions: [charge("new_b", "2027-01-02")],
                          });
                },
            });
            try {
                const id = await linkAgain(t, userId);
                await passHours(t, 27);
                await expect(bankRows(t)).resolves.toMatchObject([{ status: "relink" }]);
                expect(pulls).toBe(2);
                await t.run((ctx) => ctx.db.patch(id, { status: "active" }));
                await passHours(t, 2);
            } finally {
                restore();
            }

            await expect(live(t)).resolves.toStrictEqual(["2027-01-01 Coffee -12.34", "2027-01-02 Coffee -12.34"]);
        });

        it("gives up on a first history that never gets whole a day after the wait", async () => {
            const t = setup();
            const { userId } = await unlinked(t, []);
            let pulls = 0;
            const restore = overrideProvider("plaid", {
                transactions: () => {
                    pulls += 1;
                    return Effect.succeed({
                        cursor: Option.some("half"),
                        historyComplete: false,
                        refreshedAt: Option.some(NOW),
                        transactions: [],
                    });
                },
            });
            try {
                await linkAgain(t, userId);
                await passHours(t, 50);
                const asked = pulls;
                // The link's own pull, then one an hour from the first day's end to the second's.
                expect(asked).toBe(26);
                await passHours(t, 10);
                expect(pulls).toBe(asked);
            } finally {
                restore();
            }
        });

        it.each([
            { owner: "the bank filed", typed: false },
            { owner: "the person typed", typed: true },
        ])("keeps an entry $owner when the hold it was matched to drops", async ({ typed }) => {
            const t = setup();
            // The purchase had posted, and the new link no longer reports it.
            const { userId } = await unlinked(t, typed ? [] : [charge("a", "2027-01-02")]);
            if (typed) {
                await insertEntry(t, transactionRow(userId, "typed", { date: at("2027-01-02T08:00:00Z") }));
            }
            const id = await linkAgain(t, userId);
            await pullPage(t, id, [charge("new", "2027-01-02", { status: "pending" })]);
            await expect(live(t)).resolves.toHaveLength(1);

            await pullPage(t, id, [charge("new", "2027-01-02", { amountMinor: 0, status: "void" })]);

            await expect(live(t)).resolves.toHaveLength(1);
        });

        it("does not hold a charge back for an entry the person typed", async () => {
            const t = setup();
            const { userId } = await unlinked(t, []);
            await insertEntry(t, transactionRow(userId, "typed", { date: at("2027-01-01T15:00:00Z") }));
            const id = await linkAgain(t, userId);

            await pullPage(t, id, [charge("new", "2027-01-02")], false);

            await expect(bankRecord(t, userId, "bank:plaid:new")).resolves.toMatchObject({ localId: "typed" });
        });

        it("keeps an edit on its own charge when another name of the merchant comes first", async () => {
            const t = setup();
            const { userId } = await unlinked(t, [charge("bar", "2027-01-02", { description: "Coffee Bar" })]);
            await editRow(t, userId, "bar", { categoryId: "salary", deviceId: "phone" });
            const id = await linkAgain(t, userId);

            await pullPage(t, id, [
                charge("new", "2027-01-02", { transactedAt: at("2027-01-02T08:00:00Z") }),
                charge("new_bar", "2027-01-02", { description: "Coffee Bar" }),
            ]);

            await expect(live(t)).resolves.toHaveLength(2);
            await expect(bankRecord(t, userId, "bank:plaid:new_bar")).resolves.toMatchObject({
                localId: await localIdOf(userId, "bank:plaid:bar"),
            });
        });

        it("removes the entry of a matched charge the bank takes back after it posted", async () => {
            const t = setup();
            const { userId } = await unlinked(t, [charge("a", "2027-01-02")]);
            const id = await linkAgain(t, userId);
            await pullPage(t, id, [charge("new", "2027-01-02")]);

            await pullPage(t, id, [charge("new", "2027-01-02", { amountMinor: 0, status: "void" })]);

            await expect(live(t)).resolves.toStrictEqual([]);
        });

        it("matches a typed entry to the charge nearest in time, as on any other link", async () => {
            const t = setup();
            const { userId } = await unlinked(t, []);
            await insertEntry(t, transactionRow(userId, "early", { date: at("2027-01-02T08:00:00Z") }));
            await insertEntry(t, transactionRow(userId, "near", { date: at("2027-01-02T14:59:00Z") }));
            const id = await linkAgain(t, userId);

            await pullPage(t, id, [charge("new", "2027-01-02")]);

            await expect(bankRecord(t, userId, "bank:plaid:new")).resolves.toMatchObject({ localId: "near" });
        });

        it("holds back one charge for one entry", async () => {
            const t = setup();
            const { userId } = await unlinked(t, [charge("a", "2027-01-01")]);
            const id = await linkAgain(t, userId);
            const page = [charge("new_b", "2027-01-02"), charge("new_c", "2027-01-02")];

            await pullPage(t, id, page, false);
            await expect(live(t)).resolves.toStrictEqual(["2027-01-01 Coffee -12.34", "2027-01-02 Coffee -12.34"]);
            await pullPage(t, id, page);

            await expect(live(t)).resolves.toHaveLength(2);
        });

        it("settles a charge that posted before a hold that may still drop", async () => {
            const t = setup();
            const { userId } = await unlinked(t, [charge("a", "2027-01-02")]);
            const id = await linkAgain(t, userId);
            await pullPage(t, id, [charge("hold", "2027-01-02", { status: "pending" }), charge("new_a", "2027-01-02")]);
            await expect(live(t)).resolves.toHaveLength(2);

            await pullPage(t, id, [charge("hold", "2027-01-02", { amountMinor: 0, status: "void" })]);

            await expect(live(t)).resolves.toStrictEqual(["2027-01-02 Coffee -12.34"]);
        });

        it("follows a later correction on an untouched entry, and keeps the fields a person edited", async () => {
            const t = setup();
            const { userId } = await unlinked(t, [
                charge("a", "2027-01-02"),
                charge("b", "2027-01-03", { description: "Lunch" }),
            ]);
            await editRow(t, userId, "b", { deviceId: "phone", note: "Lunch with Ana" });
            const id = await linkAgain(t, userId);
            await pullPage(t, id, [
                charge("new_a", "2027-01-02"),
                charge("new_b", "2027-01-03", { description: "Lunch" }),
            ]);

            await pullPage(t, id, [
                charge("new_a", "2027-01-02", { amountMinor: -1500, description: "Coffee bar" }),
                charge("new_b", "2027-01-03", { amountMinor: -1600, description: "Lunch spot" }),
            ]);

            await expect(live(t)).resolves.toStrictEqual([
                "2027-01-02 Coffee bar -15",
                "2027-01-03 Lunch with Ana -16",
            ]);
        });

        it("leaves a typed entry free for the charge that comes after the first history", async () => {
            const t = setup();
            const { userId } = await unlinked(t, [charge("a", "2027-01-02")]);
            await insertEntry(t, transactionRow(userId, "typed", { date: at("2027-01-02T08:00:00Z") }));
            const id = await linkAgain(t, userId);

            await pullPage(t, id, [charge("new_a", "2027-01-02")]);
            await pullPage(t, id, [charge("second", "2027-01-02")]);

            await expect(live(t)).resolves.toHaveLength(2);
        });

        it("gives a charge whose id survived its own entry back, so a deleted one stays deleted", async () => {
            const t = setup();
            const { userId } = await unlinked(t, [charge("a", "2027-01-02"), charge("b", "2027-01-02")]);
            await editRow(t, userId, "a", { deletedAt: NOW });
            const id = await linkAgain(t, userId);

            await pullPage(t, id, [charge("a", "2027-01-02"), charge("b", "2027-01-02")]);

            await expect(live(t)).resolves.toHaveLength(1);
        });

        it("keeps both charges when an old id comes back after a new one took its entry", async () => {
            const t = setup();
            const { userId } = await unlinked(t, [charge("a", "2027-01-02")]);
            const id = await linkAgain(t, userId);
            await pullPage(t, id, [charge("new", "2027-01-02")]);

            await pullPage(t, id, [charge("a", "2027-01-02")]);

            await expect(live(t)).resolves.toHaveLength(2);
        });

        it("shows the charge in the gaps it does not cover: a renamed ledger account and a deleted charge", async () => {
            const renamed = setup();
            const first = await unlinked(renamed, [charge("a", "2027-01-02")], "House money");
            await pullPage(renamed, await linkAgain(renamed, first.userId), [charge("new", "2027-01-02")]);
            await expect(live(renamed)).resolves.toHaveLength(2);

            const deleted = setup();
            const second = await unlinked(deleted, [charge("a", "2027-01-02")]);
            await editRow(deleted, second.userId, "a", { deletedAt: NOW });
            await pullPage(deleted, await linkAgain(deleted, second.userId), [charge("new", "2027-01-02")]);
            await expect(live(deleted)).resolves.toStrictEqual(["2027-01-02 Coffee -12.34"]);
        });

        it("never matches an entry without a record on an account a new link continued", async () => {
            const t = setup();
            const { userId } = await unlinked(t, [charge("a", "2027-01-02")]);
            const id = await linkAgain(t, userId);
            await t.run((ctx) => ctx.db.patch(id, { status: "disconnected" }));
            await save(t, userId, [fresh({ connection: "item_third", id: "acct_third" })]);
            await expect(bankRows(t)).resolves.toMatchObject([{ _id: id, accountId: "acct_third" }]);

            await pullPage(t, id, [charge("new", "2027-01-02")]);

            await expect(live(t)).resolves.toHaveLength(2);
        });

        it("leaves the opening balance alone when the link files into the old account", async () => {
            const t = setup();
            const { userId } = await unlinked(t, [charge("a", "2027-01-02")]);
            const accounts = () => t.run((ctx) => ctx.db.query("accounts").collect());
            const before = await accounts();
            vi.setSystemTime(Date.now() + 1000);
            await t.mutation(internal.banking.saveAccounts, {
                accounts: [
                    fresh({ balance: { asOf: NOW - 1000, currency: "USD", currentMinor: 50_000 }, balances: true }),
                ],
                grant: null,
                provider: "plaid",
                repair: false,
                userId,
            });
            const [bankRow] = await bankRows(t);

            await pullPage(t, bankRow?._id ?? fail("expected the new link"), [charge("new", "2027-01-02")]);

            await expect(accounts()).resolves.toStrictEqual(before);
        });

        it("writes nothing for a pull that lost its lease", async () => {
            const t = setup();
            const { userId } = await unlinked(t, [charge("a", "2027-01-02")]);
            const id = await linkAgain(t, userId);
            await claimLease(t, id);

            await expect(
                t.mutation(internal.banking.claimRows, {
                    id,
                    lease: "stale",
                    pass: "sameDay",
                    txs: [charge("new", "2027-01-02")],
                })
            ).resolves.toBeNull();
            await expect(t.run((ctx) => ctx.db.query("bankEntries").collect())).resolves.toStrictEqual([]);
        });

        it("looks at each of a day's equal entries once per batch, so they fit the database's read limits", async () => {
            const t = convexTest({ modules, schema, transactionLimits: true });
            mcpTest.register(t);
            revenuecatTest.register(t);
            const { userId } = await unlinked(t, [charge("a", "2027-01-02")]);
            const { _creationTime, _id, ...row } = await rowOf(t, userId, "a");
            const id = await linkAgain(t, userId);
            const other = await insertBank(t, userId, { accountId: "acct_other", filesInto: "checking" });
            await t.run(async (ctx) => {
                for (let index = 0; index < 60; index += 1) {
                    const localId = `taken_${index}`;
                    await ctx.db.insert("transactions", { ...row, date: row.date - 1, localId });
                    await ctx.db.insert("bankEntries", {
                        amount: row.amount,
                        bankAccountId: other,
                        date: row.date,
                        key: `bank:stripe:${localId}`,
                        localId,
                        note: row.note,
                        origin: "filed",
                        status: "posted",
                        userId,
                        written: { amount: row.amount, date: row.date, note: row.note },
                    });
                }
            });
            const lease = await claimLease(t, id);
            const txs = Array.from({ length: 100 }, (_, index) => charge(`new_${index}`, "2027-01-02"));

            await expect(
                t.mutation(internal.banking.claimRows, { id, lease, pass: "sameDay", txs })
            ).resolves.toStrictEqual(["new_0"]);
        });

        it.each(["entries", "transfers"])(
            "stops reading when a day has too many %s, instead of failing the pull",
            async (busy) => {
                const t = convexTest({ modules, schema, transactionLimits: { documentsRead: 2100 } });
                mcpTest.register(t);
                revenuecatTest.register(t);
                const { userId } = await unlinked(t, [charge("a", "2027-01-02")]);
                const { _creationTime, _id, ...row } = await rowOf(t, userId, "a");
                const id = await linkAgain(t, userId);
                await t.run(async (ctx) => {
                    for (let index = 0; index < 2150; index += 1) {
                        await (busy === "entries"
                            ? ctx.db.insert("transactions", { ...row, amount: 1, localId: `busy_${index}` })
                            : ctx.db.insert("transfers", loanFor(userId, row, `busy_${index}`, null)));
                    }
                });
                const lease = await claimLease(t, id);

                await expect(
                    t.mutation(internal.banking.claimRows, {
                        id,
                        lease,
                        pass: "sameDay",
                        txs: [charge("new", "2027-01-02")],
                    })
                ).resolves.toStrictEqual([]);
            }
        );
    });
});
