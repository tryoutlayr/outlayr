/// <reference types="vite/client" />

import mcpTest from "@convex-dev/mcp/test";
import { filedOn, fixedOffset } from "@outlayr/money/ledger-zone";
import revenuecatTest from "convex-revenuecat/test";
import { convexTest } from "convex-test";
import type { FunctionArgs } from "convex/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import type { Transfer, Transfers } from "./mcpManagement";
import { authenticatedAs, modules, seedProUser } from "./test.helpers";

type PushRow = FunctionArgs<typeof api.sync.push>["rows"][number];
type FieldsOf<Table extends PushRow["table"]> = Extract<PushRow, { table: Table }>["fields"];

const at = (day: string) => Date.parse(`${day}T12:00:00Z`);

const account = (localId: string, kind: "asset" | "liability"): PushRow => ({
    deletedAt: null,
    fields: {
        currency: "USD",
        customColor: null,
        dateCreated: 1,
        emoji: null,
        icon: null,
        imageColor: null,
        imageKey: null,
        initialBalance: 0,
        initialBalanceDate: 1,
        initialBalanceUsd: 0,
        kind,
        name: localId,
        sortOrder: 0,
    },
    localId,
    table: "accounts",
    updatedAt: 1,
});

const entry = (localId: string, fields: Partial<FieldsOf<"transactions">>): PushRow => ({
    deletedAt: null,
    fields: {
        accountId: "card",
        amount: 0,
        amountUsd: fields.amount ?? 0,
        categoryId: null,
        currency: "USD",
        customColor: null,
        date: at("2026-10-01"),
        day: at("2026-10-01"),
        details: null,
        emoji: null,
        exchangeRate: 1,
        exchangeRateType: null,
        icon: null,
        imageColor: null,
        imageKey: null,
        income: false,
        month: at("2026-10-01"),
        note: "",
        onceRecurring: false,
        recurringCoefficient: 1,
        recurringEndDate: null,
        recurringType: 0,
        ...fields,
    },
    localId,
    table: "transactions",
    updatedAt: 1,
});

const transfer = (
    localId: string,
    amount: number,
    fields: Partial<FieldsOf<"transfers">> = {}
): Extract<PushRow, { table: "transfers" }> => {
    const date = fields.date ?? at("2026-11-10");
    return {
        deletedAt: null,
        fields: {
            ...filedOn(date, fixedOffset(-4 * 3_600_000)),
            date,
            dateCreated: 1,
            exchangeRate: 1,
            exchangeRateType: null,
            fromAccountId: "bank",
            fromAmount: amount,
            fromAmountUsd: amount,
            fromCurrency: "USD",
            installmentPlanId: null,
            note: "",
            toAccountId: "card",
            toAmount: amount,
            toAmountUsd: amount,
            toCurrency: "USD",
            ...fields,
        },
        localId,
        table: "transfers",
        updatedAt: 1,
    };
};

const plan = (localId: string, amount: number, dueDays: readonly string[]): PushRow[] => [
    entry(`${localId}-purchase`, { amount: amount * dueDays.length, note: localId }),
    {
        deletedAt: null,
        fields: { accountId: "card", dateCreated: 1, transactionId: `${localId}-purchase` },
        localId,
        table: "installmentPlans",
        updatedAt: 1,
    },
    ...dueDays.map((day, index): PushRow => ({
        deletedAt: null,
        fields: { amount, dueDate: at(day), planId: localId, sequence: index + 1 },
        localId: `${localId}-${index + 1}`,
        table: "installments",
        updatedAt: 1,
    })),
];

const LAPTOP = plan("laptop", 100, ["2026-11-01", "2026-12-01", "2027-01-01"]);

// Otherwise the first test loads the server's modules inside its own five seconds.
beforeAll(async () => {
    vi.stubEnv("CONVEX_SITE_URL", "https://example.convex.site");
    const t = convexTest(schema, modules);
    mcpTest.register(t);
    await t.fetch("/mcp", { method: "POST" });
});

beforeEach(() => {
    vi.stubEnv("CONVEX_SITE_URL", "https://example.convex.site");
    vi.useFakeTimers({ now: at("2026-12-22"), toFake: ["Date"] });
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
});

async function connected(rows: PushRow[]) {
    const t = convexTest(schema, modules);
    mcpTest.register(t);
    revenuecatTest.register(t);
    const owner = await seedProUser(t);
    await authenticatedAs(t, owner).mutation(api.sync.push, {
        deviceId: "phone",
        rows: [account("bank", "asset"), account("card", "liability"), ...rows],
    });
    const { apiKey } = await t.action(internal.mcp.createApiKeyForUser, { userId: owner.userId });
    const call = async (name: string, args: Record<string, unknown> = {}) => {
        const response = await t.fetch("/mcp", {
            body: JSON.stringify({ id: 1, jsonrpc: "2.0", method: "tools/call", params: { arguments: args, name } }),
            headers: {
                accept: "application/json, text/event-stream",
                authorization: `Bearer ${apiKey}`,
                "content-type": "application/json",
                "mcp-protocol-version": "2025-06-18",
            },
            method: "POST",
        });
        const { result } = (await response.json()) as {
            result: { content: { text: string }[]; isError?: boolean };
        };
        const text = result.content[0]?.text ?? "";
        return result.isError === true ? { error: text } : (JSON.parse(text) as unknown);
    };
    const link = (paymentId: string, installments: { amount?: number; installmentId: string }[], key = "first") =>
        call("link_installment_payment", { idempotencyKey: key, installments, paymentId });
    const stored = () =>
        t.run(async (ctx) => ({
            allocations: await ctx.db.query("installmentAllocations").collect(),
            transactions: await ctx.db.query("transactions").collect(),
            transfers: await ctx.db.query("transfers").collect(),
        }));
    return { call, link, stored };
}

describe("reconciling existing transfers", () => {
    it("finds a movement once past a filtered page, without counting it as income or spending", async () => {
        const { call } = await connected([
            entry("prior", { amount: 1, day: Date.parse("2026-10-01T04:00:00Z") }),
            transfer("other", 50, { date: at("2026-11-11") }),
            transfer("match", 100, { date: Date.parse("2026-11-11T03:35:10.123Z"), note: "November Card" }),
            { ...transfer("gone", 100, { note: "card" }), deletedAt: 1 },
        ]);
        const filters = {
            from: "2026-11-10",
            fromAccountId: "bank",
            limit: 1,
            maxAmount: 100,
            minAmount: 100,
            query: "CARD",
            to: "2026-11-10",
            toAccountId: "card",
        };
        const first = (await call("search_transfers", filters)) as typeof Transfers.Type;
        expect(first).toMatchObject({ nextCursor: expect.any(String), transfers: [] });
        const second = (await call("search_transfers", {
            ...filters,
            cursor: first.nextCursor,
        })) as typeof Transfers.Type;
        expect(second.nextCursor).toBeNull();
        expect(second.transfers).toMatchObject([
            {
                amount: 100,
                currency: "USD",
                date: "2026-11-10",
                fromAccountId: "bank",
                id: "match",
                timestamp: "2026-11-11T03:35:10.123Z",
                toAccountId: "card",
                toAmount: 100,
                toCurrency: "USD",
            },
        ]);
        await expect(call("spending_summary", { monthsAgo: 1 })).resolves.toMatchObject({ income: 0, spent: 0 });
    });

    it("clears the note on an allocated payment without repricing it or losing its links", async () => {
        const date = Date.parse("2026-11-10T12:35:00Z");
        const { call, link, stored } = await connected([
            ...LAPTOP,
            transfer("payment", 120, {
                date,
                exchangeRate: 1.25,
                exchangeRateType: "custom",
                fromAmountUsd: 125,
                fromCurrency: "EUR",
                note: "Wrong reference",
                splitForId: "split",
                toAmount: 150,
                toAmountUsd: 150,
            }),
            entry("fee", {
                amount: 3,
                date,
                day: Date.parse("2026-11-10T04:00:00Z"),
                note: "Bank fee",
                transferId: "payment",
            }),
        ]);
        await link("payment", [{ installmentId: "laptop-1" }]);
        const before = await stored();
        const balances = await call("account_balances");
        const [payment] = before.transfers;
        const args = { expectedVersion: payment?.seq, transferId: "payment" };
        const edited = (await call("update_transfer", {
            ...args,
            patch: { date: "2026-11-10", note: null },
        })) as typeof Transfer.Type;
        expect(edited).toMatchObject({
            allocations: [{ amount: 100, planId: "laptop" }],
            fees: [{ id: "fee", side: "destination" }],
            id: "payment",
            note: "",
            splitForId: "split",
            timestamp: "2026-11-10T12:35:00.000Z",
        });
        await expect(call("update_transfer", { ...args, patch: { amount: 50 } })).resolves.toMatchObject({
            error: expect.any(String),
        });
        await expect(
            call("update_transfer", { ...args, expectedVersion: edited.version, patch: { toAmount: 99 } })
        ).resolves.toMatchObject({ error: expect.any(String) });
        await expect(stored()).resolves.toStrictEqual({
            ...before,
            transfers: [{ ...payment, deviceId: "mcp", note: "", seq: edited.version, updatedAt: expect.any(Number) }],
        });
        await expect(call("account_balances")).resolves.toStrictEqual(balances);
    });

    it("updates each balance once and moves or removes the fee with its original row", async () => {
        const { call, stored } = await connected([transfer("move", 100), account("cash", "asset")]);
        const edit = async (patch: Record<string, unknown>) => {
            const [row] = (await stored()).transfers;
            return call("update_transfer", { expectedVersion: row?.seq, patch, transferId: "move" });
        };
        await expect(edit({ date: " ", note: null })).resolves.toMatchObject({ error: expect.any(String) });
        await expect(edit({ timestamp: "2026-11-10T09:27:00" })).resolves.toMatchObject({ error: expect.any(String) });
        await expect(edit({ timestamp: "2026-11-10T09:27:00Z", date: "2026-11-11" })).resolves.toMatchObject({
            error: expect.any(String),
        });
        await expect(edit({ amount: 80, sourceFee: 2, timestamp: "2026-11-10T09:27:00-04:00" })).resolves.toMatchObject(
            {
                amount: 80,
                fees: [{ accountId: "bank", amount: 2 }],
                toAmount: 80,
            }
        );
        const [fee] = (await stored()).transactions;
        await expect(edit({ fromAccountId: "cash", sourceFee: 3 })).resolves.toMatchObject({
            fees: [{ accountId: "cash", amount: 3, id: fee?.localId }],
        });
        await expect(call("search_transfers")).resolves.toMatchObject({
            transfers: [{ amount: 80, id: "move", timestamp: "2026-11-10T13:27:00.000Z", toAmount: 80 }],
        });
        await expect(call("account_balances")).resolves.toMatchObject({
            accounts: expect.arrayContaining([
                expect.objectContaining({ balance: 0, id: "bank" }),
                expect.objectContaining({ balance: -83, id: "cash" }),
                expect.objectContaining({ balance: 80, id: "card" }),
            ]),
        });
        await expect(edit({ sourceFee: null })).resolves.toMatchObject({ fees: [] });
        expect((await stored()).transactions).toMatchObject([{ deletedAt: expect.any(Number), localId: fee?.localId }]);
    });

    it("charges two fees left on one side once, at the total the caller names", async () => {
        const date = at("2026-11-10");
        const { call, stored } = await connected([
            transfer("move", 100, { date }),
            entry("first", { accountId: "bank", amount: 2, date, transferId: "move" }),
            entry("second", { accountId: "bank", amount: 3, date, transferId: "move" }),
        ]);
        const [row] = (await stored()).transfers;
        const args = { expectedVersion: row?.seq, transferId: "move" };
        const timestamp = "2026-11-12T13:00:00Z";
        await expect(call("update_transfer", { ...args, patch: { timestamp } })).resolves.toMatchObject({
            error: expect.any(String),
        });
        await expect(call("update_transfer", { ...args, patch: { sourceFee: 5, timestamp } })).resolves.toMatchObject({
            fees: [{ accountId: "bank", amount: 5 }],
        });
        await expect(call("account_balances")).resolves.toMatchObject({
            accounts: expect.arrayContaining([expect.objectContaining({ balance: -105, id: "bank" })]),
        });
    });

    it("corrects only what arrived when one currency came in short", async () => {
        const { call, stored } = await connected([transfer("move", 100)]);
        const [row] = (await stored()).transfers;
        await expect(
            call("update_transfer", { expectedVersion: row?.seq, patch: { toAmount: 98 }, transferId: "move" })
        ).resolves.toMatchObject({ amount: 100, toAmount: 98 });
        await expect(stored()).resolves.toMatchObject({ transfers: [{ fromAmountUsd: 100, toAmountUsd: 98 }] });
    });

    it("keeps a linked payment on its plan, and lets one that left come back", async () => {
        const { call, link, stored } = await connected([
            ...LAPTOP,
            transfer("payment", 100),
            transfer("astray", 100, { installmentPlanId: "laptop", toAccountId: "cash" }),
            account("cash", "asset"),
        ]);
        await link("payment", [{ installmentId: "laptop-1" }]);
        const move = async (transferId: string, toAccountId: string) => {
            const row = (await stored()).transfers.find((each) => each.localId === transferId);
            return call("update_transfer", { expectedVersion: row?.seq, patch: { toAccountId }, transferId });
        };
        await expect(move("payment", "cash")).resolves.toMatchObject({ error: expect.any(String) });
        await expect(move("astray", "card")).resolves.toMatchObject({ toAccountId: "card" });
        await expect(move("astray", "cash")).resolves.toMatchObject({ error: expect.any(String) });
    });

    it("keeps a transfer's time and filed day when its date is repeated after the ledger changes zones", async () => {
        const zone: PushRow = {
            deletedAt: null,
            fields: { value: "Europe/Madrid" },
            localId: "timeZone",
            table: "appMeta",
            updatedAt: 1,
        };
        const { call, stored } = await connected([
            zone,
            transfer("late", 100, { date: Date.parse("2026-11-11T03:00Z") }),
        ]);
        const { transfers } = (await call("search_transfers", {
            from: "2026-11-10",
            to: "2026-11-10",
        })) as typeof Transfers.Type;
        const [read] = transfers;
        const [before] = (await stored()).transfers;
        const edited = await call("update_transfer", {
            expectedVersion: read?.version,
            patch: { amount: 80, date: read?.date, sourceFee: 2 },
            transferId: "late",
        });
        expect(edited).toMatchObject({ amount: 80, date: "2026-11-10", timestamp: read?.timestamp });
        const { date, day, month } = before ?? {};
        await expect(stored()).resolves.toMatchObject({
            transactions: [{ date, day, month }],
            transfers: [{ date, day, month }],
        });
    });

    it("keeps a short arrival independent and leaves the split date to the parent expense", async () => {
        const { call, stored } = await connected([
            transfer("share", 100, { splitForId: "dinner", toAmount: 98.5, toAmountUsd: 98.5 }),
        ]);
        const [row] = (await stored()).transfers;
        const args = { expectedVersion: row?.seq, transferId: "share" };
        await expect(
            call("update_transfer", { ...args, patch: { timestamp: "2026-11-10T09:27:00Z" } })
        ).resolves.toMatchObject({ error: expect.any(String) });
        await expect(call("update_transfer", { ...args, patch: { amount: 101 } })).resolves.toMatchObject({
            amount: 101,
            toAmount: 98.5,
        });
    });

    it("carries frozen rates with swapped accounts and scales only the corrected leg", async () => {
        const date = at("2026-11-10");
        const { call, stored } = await connected([
            transfer("fx", 100, { date, fromAmountUsd: 125, fromCurrency: "EUR", toAmount: 110, toAmountUsd: 110 }),
            entry("fee", { accountId: "bank", amount: 2, amountUsd: 2.5, currency: "EUR", date, transferId: "fx" }),
        ]);
        const [row] = (await stored()).transfers;
        await expect(
            call("update_transfer", {
                expectedVersion: row?.seq,
                patch: { fromAccountId: "card", toAccountId: "bank", toAmount: 80 },
                transferId: "fx",
            })
        ).resolves.toMatchObject({ fees: [{ id: "fee", side: "destination" }] });
        await expect(stored()).resolves.toMatchObject({
            transactions: [{ accountId: "bank", amountUsd: 2.5 }],
            transfers: [
                {
                    fromAmount: 110,
                    fromAmountUsd: 110,
                    fromCurrency: "USD",
                    toAmount: 80,
                    toAmountUsd: 100,
                    toCurrency: "EUR",
                },
            ],
        });
    });
});

const statuses = (...expected: [id: string, status: string, remaining: number][]) =>
    expected.map(([id, status, remaining]) => expect.objectContaining({ id, remaining, status }));

describe("linking an existing payment to installments", () => {
    it("marks the installments paid without a new payment or a balance change", async () => {
        const { call, link, stored } = await connected([...LAPTOP, transfer("november", 150)]);
        const before = { balances: await call("account_balances"), stored: await stored() };
        await expect(call("list_installments")).resolves.toMatchObject({
            payments: [{ available: 150, id: "november", planIds: ["laptop"] }],
            plans: [
                {
                    id: "laptop",
                    installments: statuses(
                        ["laptop-1", "unpaid", 100],
                        ["laptop-2", "unpaid", 100],
                        ["laptop-3", "unpaid", 100]
                    ),
                },
            ],
        });

        await expect(
            link("november", [{ installmentId: "laptop-1" }, { amount: 50, installmentId: "laptop-2" }])
        ).resolves.toMatchObject({
            available: 0,
            linked: [{ amount: 150, planId: "laptop" }],
            plans: [
                {
                    installments: statuses(
                        ["laptop-1", "paid", 0],
                        ["laptop-2", "partial", 50],
                        ["laptop-3", "unpaid", 100]
                    ),
                    remaining: 150,
                },
            ],
        });

        const after = await stored();
        await expect(call("account_balances")).resolves.toStrictEqual(before.balances);
        expect(after.transfers).toStrictEqual(before.stored.transfers);
        expect(after.transactions).toStrictEqual(before.stored.transactions);
        // Devices pull rows by seq, so the link reaches them only with one above everything they already hold.
        const seen = Math.max(...[...after.transfers, ...after.transactions].map((row) => row.seq));
        expect(after.allocations).toStrictEqual([
            expect.objectContaining({ amount: 150, planId: "laptop", transferId: "november" }),
        ]);
        expect(after.allocations[0]?.seq).toBeGreaterThan(seen);
    });

    it("applies a retried link once, even in another order, and holds the key to its request", async () => {
        const { link, stored } = await connected([...LAPTOP, transfer("november", 300)]);
        const wanted = [{ installmentId: "laptop-1" }, { amount: 20, installmentId: "laptop-2" }];

        const first = await link("november", wanted);
        await expect(link("november", wanted.toReversed())).resolves.toStrictEqual(first);
        await expect(link("november", [{ amount: 30, installmentId: "laptop-1" }])).resolves.toStrictEqual({
            error: expect.stringContaining("idempotency key"),
        });
        const { allocations } = await stored();
        expect(allocations.map((row) => row.amount)).toStrictEqual([120]);
    });

    it("adds up two separate links from one payment to the same plan", async () => {
        const { link } = await connected([...LAPTOP, transfer("november", 300)]);
        await link("november", [{ installmentId: "laptop-1" }]);
        await expect(link("november", [{ installmentId: "laptop-2" }], "second")).resolves.toMatchObject({
            available: 100,
            linked: [{ amount: 100, planId: "laptop" }],
            plans: [{ paid: 200, remaining: 100 }],
        });
    });

    it("refuses to link more than the payment has left, across plans, and saves nothing", async () => {
        const { link, stored } = await connected([
            ...LAPTOP,
            ...plan("phone", 60, ["2026-11-05"]),
            transfer("november", 150),
        ]);
        await expect(
            link("november", [{ installmentId: "laptop-1" }, { installmentId: "phone-1" }])
        ).resolves.toStrictEqual({
            error: expect.stringContaining("150 USD left to link"),
        });
        expect((await stored()).allocations).toStrictEqual([]);

        await expect(
            link("november", [{ installmentId: "laptop-1" }, { amount: 50, installmentId: "phone-1" }])
        ).resolves.toMatchObject({ available: 0, linked: [{ amount: 100 }, { amount: 50 }] });
    });

    it("refuses to skip an older unpaid installment, which the payment would cover instead", async () => {
        const { link } = await connected([...LAPTOP, transfer("november", 300)]);
        await expect(link("november", [{ installmentId: "laptop-2" }])).resolves.toStrictEqual({
            error: expect.stringContaining("laptop-1"),
        });
        await expect(
            link("november", [{ amount: 40, installmentId: "laptop-1" }, { installmentId: "laptop-2" }])
        ).resolves.toStrictEqual({ error: expect.stringContaining("in full") });
    });

    it("counts fees and money already paid before deciding what is left", async () => {
        const { call, link } = await connected([
            ...LAPTOP,
            entry("fee", { amount: 5, installmentId: "laptop-1" }),
            transfer("tagged", 30, { installmentPlanId: "laptop" }),
            transfer("november", 300),
        ]);
        await expect(call("list_installments")).resolves.toMatchObject({
            payments: [{ id: "november" }],
            plans: [
                {
                    installments: statuses(
                        ["laptop-1", "partial", 75],
                        ["laptop-2", "unpaid", 100],
                        ["laptop-3", "unpaid", 100]
                    ),
                },
            ],
        });
        await expect(link("november", [{ amount: 100, installmentId: "laptop-1" }])).resolves.toStrictEqual({
            error: expect.stringContaining("at most 75 USD"),
        });
    });

    it.each([
        ["already tagged to a plan", { installmentPlanId: "laptop" }, "already recorded"],
        ["made to another account", { fromAccountId: "card", toAccountId: "bank" }, "did not go to card"],
        ["older than the purchase", { date: at("2026-09-01") }, "before the purchase"],
        ["still in the future", { date: at("2027-01-10") }, "not happened yet"],
    ])("neither offers nor links a payment %s", async (_case, fields, reason) => {
        const { call, link } = await connected([...LAPTOP, transfer("move", 50, fields)]);
        await expect(call("list_installments")).resolves.toMatchObject({ payments: [] });
        await expect(link("move", [{ amount: 10, installmentId: "laptop-1" }])).resolves.toStrictEqual({
            error: expect.stringContaining(reason),
        });
    });
});
