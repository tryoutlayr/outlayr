/// <reference types="vite/client" />

import mcpTest from "@convex-dev/mcp/test";
import revenuecatTest from "convex-revenuecat/test";
import { convexTest } from "convex-test";
import type { FunctionArgs } from "convex/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import { authenticatedAs, seedProUser } from "./test.helpers";

const modules = import.meta.glob("../convex/**/*.ts");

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

const transfer = (localId: string, amount: number, fields: Partial<FieldsOf<"transfers">> = {}): PushRow => {
    const date = fields.date ?? at("2026-11-10");
    return {
        deletedAt: null,
        fields: {
            date,
            dateCreated: 1,
            day: date,
            exchangeRate: 1,
            exchangeRateType: null,
            fromAccountId: "bank",
            fromAmount: amount,
            fromAmountUsd: amount,
            fromCurrency: "USD",
            installmentPlanId: null,
            month: date,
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
