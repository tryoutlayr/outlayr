import { fixedOffset } from "@outlayr/money/ledger-zone";
import { describe, expect, it } from "vite-plus/test";

import { startOfDay } from "./dashboard-series-ledger";
import { planRows } from "./plan-edits";

const NOW = Date.UTC(2026, 10, 8, 15);
const HOUR = 3_600_000;
// Kiritimati, a day ahead of most browsers: a schedule laid out on the device clock lands on the wrong day.
const ledgerZone = { offsetAt: fixedOffset(14 * HOUR) };
const day = (key: string) => startOfDay(ledgerZone, key);
const synced = { deletedAt: null, restoredAt: null, updatedAt: NOW - 1000 };

const purchase = {
    ...synced,
    accountId: "card",
    amount: 600,
    currency: "USD",
    date: day("2026-10-01"),
    income: false,
    localId: "purchase",
};

function ledger(paid: number, fees: readonly { amount: number; installmentId: string }[] = []) {
    return {
        ...ledgerZone,
        books: {
            accounts: [{ ...synced, currency: "USD", localId: "card" }],
            exchangeRates: [],
            installmentAllocations: [],
            installmentPlans: [{ ...synced, accountId: "card", localId: "plan", transactionId: "purchase" }],
            installments: ["2026-10-15", "2026-11-15", "2026-12-15"].map((key, index) => ({
                ...synced,
                amount: 200,
                dueDate: day(key),
                localId: `cuota-${index + 1}`,
                planId: "plan",
                restoredAt: index === 1 ? NOW + 5000 : null,
                sequence: index + 1,
            })),
            outsidePayments: [{ ...synced, amount: paid, date: day("2026-10-15"), localId: "paid", planId: "plan" }],
            transactions: [
                purchase,
                ...fees.map((fee, index) => ({
                    ...synced,
                    ...fee,
                    accountId: "card",
                    currency: "USD",
                    date: day("2026-10-20"),
                    income: false,
                    localId: `fee-${index}`,
                })),
            ],
            transfers: [],
        },
    } as never;
}

const costing = (amount: number, currency = "USD", amountUsd = amount) => ({
    amount,
    amountUsd,
    currency,
    date: new Date(purchase.date),
});

const rowsOf = (result: ReturnType<typeof planRows>) => ("rows" in result ? result.rows : []);

describe("planRows", () => {
    it("moves only the pending installments when the price changes, and adds up to it to the cent", () => {
        const rows = rowsOf(planRows(ledger(200), purchase as never, costing(700.01), undefined, NOW));
        expect(rows.map((row) => row.fields)).toMatchObject([
            { amount: 200, dueDate: day("2026-10-15") },
            { amount: 250, dueDate: day("2026-11-15") },
            { amount: 250.01, dueDate: day("2026-12-15") },
        ]);
    });

    it("opens a later era on every row, so a stale edit from another device loses", () => {
        const rows = rowsOf(planRows(ledger(200), purchase as never, costing(700), undefined, NOW));
        expect(rows.map((row) => row.restoredAt)).toStrictEqual([NOW, NOW + 5001, NOW]);
    });

    it("lays new installments out on the ledger's days, not the browser's", () => {
        const layout = { count: 4, every: "monthly", firstDue: new Date(day("2026-11-30")) } as const;
        const rows = rowsOf(planRows(ledger(200), purchase as never, costing(600), layout, NOW));
        expect(rows.slice(1).map((row) => row.fields)).toMatchObject([
            { dueDate: day("2026-11-30") },
            { dueDate: day("2026-12-30") },
            { dueDate: day("2027-01-30") },
        ]);
    });

    it("keeps a late fee owed when its installment is taken off the plan", () => {
        const layout = { count: 1, every: "monthly", firstDue: null } as const;
        const fees = [1, 2, 3].map((n) => ({ amount: 5, installmentId: `cuota-${n}` }));
        const rows = rowsOf(planRows(ledger(0, fees), purchase as never, costing(600), layout, NOW));
        const gone = rows.flatMap((row) => (row.table === "installments" && row.deletedAt !== null ? row.localId : []));
        expect(gone).toStrictEqual(["cuota-2", "cuota-3"]);
        const moved = rows.flatMap((row) => (row.table === "transactions" ? [row.fields.installmentId] : []));
        expect(moved).toStrictEqual(["cuota-1", "cuota-1"]);
    });

    it("follows a purchase moved to another currency, even with the same number", () => {
        const rows = rowsOf(planRows(ledger(200), purchase as never, costing(600, "EUR", 660), undefined, NOW));
        expect(rows.map((row) => row.fields)).toMatchObject([{ amount: 200 }, { amount: 230 }, { amount: 230 }]);
    });

    it("counts only what a transfer had left after the plan it paid first", () => {
        const shared = ledger(0) as { books: Record<string, object[]> };
        shared.books.installmentPlans?.push({
            ...synced,
            accountId: "card",
            localId: "first",
            transactionId: "another",
        });
        shared.books.transfers?.push({
            ...synced,
            date: NOW,
            fromAccountId: "bank",
            localId: "transfer",
            toAccountId: "card",
            toAmount: 100,
            toCurrency: "USD",
        });
        shared.books.installmentAllocations?.push(
            { ...synced, amount: 80, dateCreated: 1, localId: "a", planId: "first", transferId: "transfer" },
            { ...synced, amount: 70, dateCreated: 2, localId: "b", planId: "plan", transferId: "transfer" }
        );
        expect(planRows(shared as never, purchase as never, costing(19), undefined, NOW)).toStrictEqual({
            problem: { kind: "price-below-paid", minimum: 20 },
        });
    });

    it("refuses a price under what is already paid", () => {
        expect(planRows(ledger(250), purchase as never, costing(249), undefined, NOW)).toStrictEqual({
            problem: { kind: "price-below-paid", minimum: 250 },
        });
    });
});
