/// <reference types="vite/client" />

import mcpTest from "@convex-dev/mcp/test";
import revenuecatTest from "convex-revenuecat/test";
import { convexTest } from "convex-test";
import type { FunctionArgs } from "convex/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import { authenticatedAs, modules, seedProUser } from "./test.helpers";

type PushRow = FunctionArgs<typeof api.sync.push>["rows"][number];

const synced = { deletedAt: null, updatedAt: 1 };
const caracas = (day: string, time = "00:00:00") => Date.parse(`${day}T${time}-04:00`);

const account = (localId: string, kind: "asset" | "liability", currency = "USD"): PushRow => ({
    ...synced,
    fields: {
        currency,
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
});

const payment = (localId: string, amount: number, date: number): PushRow => ({
    ...synced,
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
    },
    localId,
    table: "transfers",
});

const LAPTOP = {
    accountId: "card",
    amount: 900,
    count: 3,
    currency: "USD",
    date: "2026-10-15",
    every: "monthly",
    idempotencyKey: "laptop",
    name: "Laptop",
    paidInstallments: 0,
};

// Otherwise the first test loads the server's modules inside its own five seconds.
beforeAll(async () => {
    vi.stubEnv("CONVEX_SITE_URL", "https://example.convex.site");
    const t = convexTest(schema, modules);
    mcpTest.register(t);
    await t.fetch("/mcp", { method: "POST" });
});

beforeEach(() => {
    vi.stubEnv("CONVEX_SITE_URL", "https://example.convex.site");
    vi.useFakeTimers({ now: caracas("2026-12-22", "12:00:00"), toFake: ["Date"] });
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
});

async function connected(...rows: PushRow[]) {
    const t = convexTest(schema, modules);
    mcpTest.register(t);
    revenuecatTest.register(t);
    const owner = await seedProUser(t);
    const zone: PushRow = {
        ...synced,
        fields: { value: "America/Caracas" },
        localId: "timeZone",
        table: "appMeta",
    };
    await authenticatedAs(t, owner).mutation(api.sync.push, {
        deviceId: "phone",
        rows: [zone, account("bank", "asset"), account("card", "liability"), ...rows],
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
    const buy = (args: Record<string, unknown> = {}) => call("create_installment_purchase", { ...LAPTOP, ...args });
    const stored = () =>
        t.run(async (ctx) => ({
            allocations: await ctx.db.query("installmentAllocations").collect(),
            installments: await ctx.db.query("installments").collect(),
            outside: await ctx.db.query("outsidePayments").collect(),
            plans: await ctx.db.query("installmentPlans").collect(),
            transactions: await ctx.db.query("transactions").collect(),
        }));
    const owed = async () => {
        const { accounts } = (await call("account_balances")) as { accounts: { balance: number; id: string }[] };
        return accounts.find((row) => row.id === "card")?.balance;
    };
    const phone = {
        pull: async (cursor: number) => (await authenticatedAs(t, owner).query(api.sync.pullSince, { cursor })).rows,
        push: (row: PushRow) => authenticatedAs(t, owner).mutation(api.sync.push, { deviceId: "phone", rows: [row] }),
    };
    return { buy, call, owed, phone, stored, t };
}

const NOTHING = { allocations: [], installments: [], outside: [], plans: [], transactions: [] };

describe("recording a purchase in installments", () => {
    it("saves one expense and one plan, once, and leaves what is past due owed", async () => {
        const { buy, call, owed, stored } = await connected();
        const first = await buy();
        expect(first).toMatchObject({
            linked: [],
            paidOutside: 0,
            plan: {
                installments: [
                    { amount: 300, dueDate: "2026-11-15", overdue: true, status: "unpaid" },
                    { amount: 300, dueDate: "2026-12-15", overdue: true, status: "unpaid" },
                    { amount: 300, dueDate: "2027-01-15", overdue: false, status: "unpaid" },
                ],
                remaining: 900,
            },
            purchase: { amount: 900, date: "2026-10-15" },
        });
        const saved = await stored();
        expect(saved).toMatchObject({
            outside: [],
            plans: [{ transactionId: saved.transactions[0]?.localId }],
            transactions: [{ amount: 900, date: caracas("2026-10-15") }],
        });
        expect(saved.installments.map((row) => row.dueDate)).toStrictEqual([
            caracas("2026-11-15"),
            caracas("2026-12-15"),
            caracas("2027-01-15"),
        ]);
        await expect(owed()).resolves.toBe(-900);

        await expect(buy()).resolves.toStrictEqual(first);
        await expect(buy({ amount: 901 })).resolves.toMatchObject({ error: expect.any(String) });
        await expect(stored()).resolves.toStrictEqual(saved);

        const { purchase } = first as { purchase: { id: string; version: number } };
        await call("delete_entry", { entryId: purchase.id, expectedVersion: purchase.version });
        await expect(buy()).resolves.toMatchObject({ error: expect.stringContaining("deleted") });
    });

    it("gives the last installment the rounding and keeps a month-end due day", async () => {
        const { buy } = await connected();
        await expect(buy({ amount: 100, date: "2026-08-31" })).resolves.toMatchObject({
            plan: {
                installments: [
                    { amount: 33.33, dueDate: "2026-09-30" },
                    { amount: 33.33, dueDate: "2026-10-31" },
                    { amount: 33.34, dueDate: "2026-11-30" },
                ],
                total: 100,
            },
        });
    });

    it("keeps individual dates, amounts and fees, and counts only the upfront and what was said to be paid", async () => {
        const { buy, owed, stored } = await connected();
        const terms = {
            amount: 1000,
            count: undefined,
            every: undefined,
            feeName: "Recargo",
            installments: [
                { amount: 350, dueDate: "2026-12-05" },
                { amount: 250, dueDate: "2026-11-02", fee: 5 },
            ],
            paidInstallments: 1,
            upfront: 400,
        };
        await expect(
            buy({ ...terms, installments: [{ amount: 599, dueDate: "2026-12-05" }], paidInstallments: 0 })
        ).resolves.toMatchObject({ error: expect.stringContaining("999") });
        await expect(stored()).resolves.toStrictEqual(NOTHING);

        await expect(buy(terms)).resolves.toMatchObject({
            paidOutside: 655,
            plan: {
                installments: [
                    { amount: 400, dueDate: "2026-10-15", status: "paid", upfront: true },
                    { amount: 255, dueDate: "2026-11-02", fee: 5, status: "paid" },
                    { amount: 350, dueDate: "2026-12-05", overdue: true, status: "unpaid" },
                ],
                remaining: 350,
            },
        });
        const { outside, transactions } = await stored();
        expect(outside).toMatchObject([
            { amount: 400, date: caracas("2026-10-15") },
            { amount: 255, date: caracas("2026-11-02") },
        ]);
        expect(transactions).toMatchObject([{ amount: 1000 }, { amount: 5, note: "Recargo" }]);
        await expect(owed()).resolves.toBe(-350);
    });

    it("never counts a recorded payment twice, and links one only when named", async () => {
        const { buy, owed, stored } = await connected(
            payment("early", 300, caracas("2026-10-14", "20:00:00")),
            payment("november", 300, caracas("2026-11-14", "09:00:00"))
        );
        await expect(buy({ paidInstallments: 1 })).resolves.toMatchObject({
            error: expect.stringContaining("november"),
        });
        // One payment that covered two installments is no single installment's amount.
        const both = await connected(payment("both", 600, caracas("2026-12-20")));
        await expect(both.buy({ paidInstallments: 2 })).resolves.toMatchObject({
            error: expect.stringContaining("both"),
        });
        await expect(buy({ paymentIds: ["november"] })).resolves.toMatchObject({ error: expect.any(String) });
        await expect(buy({ paidInstallments: 1, paymentIds: ["early"] })).resolves.toMatchObject({
            error: expect.stringContaining("early"),
        });
        await expect(stored()).resolves.toStrictEqual(NOTHING);

        const args = { paidInstallments: 2, paymentIds: ["november"] };
        const first = await buy(args);
        expect(first).toMatchObject({
            linked: [{ amount: 300, paymentId: "november" }],
            paidOutside: 300,
            plan: { paid: 600, remaining: 300 },
        });
        // 600 already paid by transfers, 300 paid outside, 900 charged.
        await expect(owed()).resolves.toBe(0);
        await expect(buy(args)).resolves.toStrictEqual(first);
    });

    it("values a purchase in the account's own currency at the rate of its day", async () => {
        const { buy, stored, t } = await connected(account("tarjeta", "liability", "EUR"));
        await t.run(async (ctx) => {
            for (const [date, rate] of [
                ["2026-10-15", 0.8],
                ["2026-12-20", 0.5],
            ] as const) {
                await ctx.db.insert("exchangeRates", {
                    date,
                    fetchedAt: 1,
                    quote: "EUR",
                    rate,
                    rateType: "official",
                    source: "openexchangerates",
                });
            }
        });
        await expect(buy({ accountId: "tarjeta" })).resolves.toMatchObject({ error: expect.stringContaining("EUR") });
        await expect(buy({ accountId: "tarjeta", amount: 1000, currency: "EUR", upfront: 100 })).resolves.toMatchObject(
            { plan: { currency: "EUR", remaining: 900 } }
        );
        await expect(stored()).resolves.toMatchObject({
            outside: [{ amount: 100, amountUsd: 125 }],
            transactions: [{ amount: 1000, amountUsd: 1250, currency: "EUR" }],
        });
    });
});

interface Edited {
    plan: {
        id: string;
        installments: { dueDate: string; id: string; paid: number; remaining: number; status: string }[];
        priceDifference: number | null;
        version: number;
    };
    purchase: { id: string; version: number };
}

const refusal = (text: string) => ({ error: expect.stringContaining(text) });

describe("correcting a purchase in installments", () => {
    async function bought(args: Record<string, unknown> = {}, ...rows: PushRow[]) {
        const kit = await connected(...rows);
        const created = (await kit.buy(args)) as Edited;
        const ids = created.plan.installments.map((row) => row.id);
        const edit = (change: Record<string, unknown>, expectedVersion = created.plan.version) =>
            kit.call("update_installment_plan", { expectedVersion, planId: created.plan.id, ...change });
        const plans = async (includePaid = false) =>
            ((await kit.call("list_installments", { includePaid })) as { plans: Edited["plan"][] }).plans;
        return { ...kit, created, edit, ids, plans };
    }

    it("moves one unpaid due date without recording a payment, once, and refuses a stale version", async () => {
        const { edit, ids, plans, stored } = await bought({ paidInstallments: 1 });
        const before = await stored();
        const move = { installments: [{ dueDate: "2027-02-28", installmentId: ids[2] }] };
        const moved = (await edit(move)) as Edited;
        expect(moved.plan).toMatchObject({
            installments: [{ paid: 300 }, { paid: 0 }, { dueDate: "2027-02-28", paid: 0, status: "unpaid" }],
            priceDifference: 0,
        });
        const after = await stored();
        expect(after.installments.map((row) => row.dueDate)).toStrictEqual([
            caracas("2026-11-15"),
            caracas("2026-12-15"),
            caracas("2027-02-28"),
        ]);
        expect({ ...after, installments: [] }).toStrictEqual({ ...before, installments: [] });

        await expect(edit(move)).resolves.toStrictEqual(moved);
        await expect(edit({ installments: [{ dueDate: "2027-03-01", installmentId: ids[2] }] })).resolves.toMatchObject(
            refusal("changed")
        );
        await expect(
            edit({ installments: [{ dueDate: "2027-02-29", installmentId: ids[2] }] }, moved.plan.version)
        ).resolves.toMatchObject({ error: expect.any(String) });
        await expect(stored()).resolves.toStrictEqual(after);
        await expect(plans()).resolves.toStrictEqual([moved.plan]);
    });

    it("refuses an edit that would take money off an installment, and saves none of it", async () => {
        const { edit, ids, stored } = await bought(
            { paidInstallments: 1, paymentIds: ["november"] },
            payment("november", 300, caracas("2026-11-14", "09:00:00"))
        );
        const before = await stored();
        const refused = [
            // Due before the paid one, it would take that payment.
            { installments: [{ dueDate: "2026-11-01", installmentId: ids[2] }] },
            { installments: [{ dueDate: "2027-03-01", installmentId: ids[0] }] },
            { installments: [{ amount: 299.99, installmentId: ids[0] }] },
            { installments: [{ amount: 250, installmentId: ids[1] }], purchase: { amount: 299 } },
        ];
        for (const change of refused) {
            await expect(edit(change)).resolves.toMatchObject(refusal("300"));
        }
        await expect(edit({ purchase: { date: "2026-11-15" } })).resolves.toMatchObject(refusal("november"));
        await expect(edit({ installments: [{ dueDate: "2026-10-14", installmentId: ids[0] }] })).resolves.toMatchObject(
            refusal("before the purchase")
        );
        await expect(stored()).resolves.toStrictEqual(before);

        await expect(
            edit({ installments: [{ amount: 310, installmentId: ids[0] }], purchase: { date: "2026-11-14" } })
        ).resolves.toMatchObject({
            plan: { installments: [{ paid: 300, remaining: 10, status: "partial" }, {}, {}], priceDifference: 10 },
            purchase: { date: "2026-11-14" },
        });
    });

    it("reports a price that stopped matching and leaves the other side alone", async () => {
        const { edit, ids, stored } = await bought();
        const first = (await edit({ purchase: { amount: 1000.007, name: "Laptop Pro" } })) as Edited;
        expect(first).toMatchObject({
            plan: { priceDifference: -100.01, total: 900 },
            purchase: { amount: 1000.01, name: "Laptop Pro" },
        });
        await expect(stored()).resolves.toMatchObject({
            installments: [{ amount: 300 }, { amount: 300 }, { amount: 300 }],
            transactions: [{ amount: 1000.01, amountUsd: 1000.01, date: caracas("2026-10-15") }],
        });
        await expect(
            edit({ installments: [{ amount: 400.01, installmentId: ids[2] }] }, first.plan.version)
        ).resolves.toMatchObject({ plan: { priceDifference: 0, total: 1000.01 } });
    });

    it("keeps one fee entry per installment and does not remove one that was paid", async () => {
        const paidFee = await bought({
            count: undefined,
            every: undefined,
            installments: [{ amount: 900, dueDate: "2026-11-15", fee: 5 }],
            paidInstallments: 1,
        });
        await expect(
            paidFee.edit({ installments: [{ fee: 0, installmentId: paidFee.ids[0] }] })
        ).resolves.toMatchObject(refusal("905"));

        const { edit, ids, owed, plans, stored } = await bought({ paidInstallments: 1 });
        const added = (await edit({
            feeName: "Late fee",
            installments: [{ fee: 12.5, installmentId: ids[1] }],
        })) as Edited;
        expect(added.plan).toMatchObject({
            installments: [{ paid: 300 }, { amount: 312.5, fee: 12.5, remaining: 312.5 }, {}],
            priceDifference: 0,
        });
        await expect(owed()).resolves.toBe(-612.5);
        const again = { installments: [{ fee: 12.5, installmentId: ids[1] }] };
        await expect(edit(again)).resolves.toStrictEqual(added);
        await expect(edit({ installments: [{ fee: 8, installmentId: ids[1] }] })).resolves.toMatchObject(
            refusal("changed")
        );

        const lowered = (await edit(
            { installments: [{ fee: 8, installmentId: ids[1] }] },
            added.plan.version
        )) as Edited;
        const removed = (await edit(
            { installments: [{ fee: 0, installmentId: ids[1] }] },
            lowered.plan.version
        )) as Edited;
        expect(removed.plan.version).toBeGreaterThan(lowered.plan.version);
        await expect(plans()).resolves.toStrictEqual([removed.plan]);
        const { transactions } = await stored();
        expect(transactions).toMatchObject([
            { amount: 900 },
            { amount: 8, amountUsd: 8, deletedAt: expect.any(Number), note: "Late fee" },
        ]);
        await expect(owed()).resolves.toBe(-600);
    });

    it("finds a paid plan only when asked, and still corrects its purchase", async () => {
        const { edit, ids, plans } = await bought({ paidInstallments: 3 });
        await expect(plans()).resolves.toStrictEqual([]);
        await expect(plans(true)).resolves.toMatchObject([{ remaining: 0 }]);
        await expect(edit({ purchase: { amount: 899 } })).resolves.toMatchObject(refusal("900"));
        // The fee would take part of what was paid, which is still paid.
        await expect(
            edit({ installments: [{ fee: 50, installmentId: ids[2] }], purchase: { amount: 875 } })
        ).resolves.toMatchObject(refusal("900"));
        await expect(edit({ purchase: { name: "Phone" } })).resolves.toMatchObject({
            plan: { name: "Phone", remaining: 0 },
        });
        await expect(edit({ installments: [{ fee: 5, installmentId: ids[0] }] })).resolves.toMatchObject(
            refusal("changed")
        );
    });

    it("does not compare a price in another currency, or let a split price stop adding up", async () => {
        const { created, edit, t } = await bought();
        await t.run(async (ctx) => {
            const row = await ctx.db.query("transactions").first();
            if (!row) {
                return;
            }
            // The app can keep the purchase in the shop's currency, and split it between categories.
            await ctx.db.patch(row._id, { currency: "EUR" });
            for (const [index, amount] of [600, 300].entries()) {
                await ctx.db.insert("transactionSplits", {
                    amount,
                    categoryId: `category-${index}`,
                    deletedAt: null,
                    deviceId: "phone",
                    localId: `split-${index}`,
                    seq: 1,
                    sortOrder: index,
                    transactionId: created.purchase.id,
                    updatedAt: 1,
                    userId: row.userId,
                });
            }
        });
        await expect(edit({ purchase: { name: "Desk" } })).resolves.toMatchObject({
            plan: { priceDifference: null, total: 900 },
            purchase: { amount: 900, currency: "EUR" },
        });
        const [plan] = await t.run((ctx) => ctx.db.query("transactions").collect());
        await expect(edit({ purchase: { amount: 1100 } }, plan?.seq)).resolves.toMatchObject(refusal("split"));
    });

    it("reaches a phone, and an older edit from it cannot break up amounts changed together", async () => {
        const { edit, ids, phone, stored } = await bought({ paidInstallments: 1 });
        const [, second] = (await stored()).installments;
        const read = await phone.pull(0);
        await edit({
            installments: [
                { amount: 200, installmentId: ids[1] },
                { amount: 400, installmentId: ids[2] },
            ],
        });
        await phone.push({
            deletedAt: null,
            fields: { amount: 350, dueDate: second?.dueDate ?? 0, planId: second?.planId ?? "", sequence: 2 },
            localId: ids[1] ?? "",
            table: "installments",
            // Made offline before it read the edit, on a clock that runs ahead.
            updatedAt: Date.now() + 60_000,
        });
        const { installments } = await stored();
        expect(installments.map((row) => row.amount)).toStrictEqual([300, 200, 400]);
        const pulled = await phone.pull(Math.max(...read.map((row) => row.seq)));
        expect(new Set(pulled.map((row) => row.localId))).toStrictEqual(new Set(ids));
    });
});
