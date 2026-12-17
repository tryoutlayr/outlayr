import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { describe, expect, it } from "vite-plus/test";

import type { LedgerBooks } from "@/lib/ledger-books";

import { prepareLedger } from "../../../../lib/dashboard-series-ledger";
import { periodOf } from "../../../../lib/dashboard-series-period";
import { categoryRow, ledgerBooks, transactionRow, transferRow } from "../../../../lib/test-ledger";
import { calendarOf } from "./days";

let sequence = 0;
const envelope = (localId: string) => {
    sequence += 1;
    return { deletedAt: null, deviceId: "device", localId, seq: sequence, updatedAt: 0, userId: "owner" };
};

const category = (localId: string, name: string) =>
    categoryRow({
        ...envelope(localId),
        color: "#4f9d69",
        name,
    });

const entry = (localId: string, iso: string, amount: number, categoryId: string, fields: { income?: boolean } = {}) =>
    transactionRow({
        ...envelope(localId),
        accountId: "checking",
        amount,
        amountUsd: amount,
        categoryId,
        date: Date.parse(iso),
        day: Date.parse(iso),
        income: fields.income ?? false,
        recurringType: RECURRING_TYPE.none,
    });

const booksWith = (transactions: LedgerBooks["transactions"], fields: Partial<LedgerBooks> = {}): LedgerBooks => ({
    ...ledgerBooks({
        accounts: [],
        appMeta: [{ key: "timeZone", value: "UTC" }],
        categories: [category("food", "Groceries")],
        transactions,
    }),
    ...fields,
});

const scope = { accounts: [] } as const;

describe("the Daybook calendar model", () => {
    it("groups entries by ledger day across DST instead of UTC days", () => {
        const ledger = prepareLedger(
            booksWith(
                [
                    entry("late-mar-7", "2026-03-08T04:30:00Z", 10, "food"),
                    entry("early-mar-8", "2026-03-08T05:30:00Z", 20, "food"),
                    entry("late-mar-8", "2026-03-09T03:30:00Z", 30, "food"),
                    entry("early-mar-9", "2026-03-09T04:30:00Z", 40, "food"),
                ],
                { appMeta: [{ key: "timeZone", value: "America/New_York" }] }
            ),
            Date.parse("2026-03-10T12:00:00Z")
        );
        const book = calendarOf(ledger, periodOf("2026-03", 1), scope);
        const spent = Object.fromEntries(book.kind === "year" ? [] : book.days.map((day) => [day.day, day.spent]));

        expect(spent["2026-03-07"]).toBe(10);
        expect(spent["2026-03-08"]).toBe(50);
        expect(spent["2026-03-09"]).toBe(40);
    });

    it("keeps transfers and income out of spending and daily totals", () => {
        const ledger = prepareLedger(
            booksWith(
                [
                    entry("coffee", "2026-11-01T12:00:00Z", 40, "food"),
                    entry("market", "2026-11-01T15:00:00Z", 100, "food"),
                    entry("pay", "2026-11-02T12:00:00Z", 5000, "salary", { income: true }),
                ],
                {
                    categories: [category("food", "Groceries"), category("salary", "Salary")],
                    transfers: [
                        transferRow({
                            ...envelope("transfer"),
                            date: Date.parse("2026-11-01T13:00:00Z"),
                            day: Date.parse("2026-11-01T13:00:00Z"),
                            fromAccountId: "checking",
                            fromAmount: 999,
                            fromAmountUsd: 999,
                            fromCurrency: "USD",
                            toAccountId: "savings",
                            toAmount: 999,
                            toAmountUsd: 999,
                            toCurrency: "USD",
                        }),
                    ],
                }
            ),
            Date.parse("2026-11-03T12:00:00Z")
        );
        const book = calendarOf(ledger, periodOf("2026-11", 1), scope);

        expect(book.spent).toBe(140);
        expect(book.entryCount).toBe(2);
        expect(book.income).toBe(5000);
        expect(book.categories.map((each) => each.id)).toStrictEqual(["food"]);
        if (book.kind !== "year") {
            expect(book.days.find((day) => day.day === "2026-11-01")?.spent).toBe(140);
            expect(book.days.find((day) => day.day === "2026-11-02")?.spent).toBe(0);
        }
    });

    it("lets a refund reduce the day and its category", () => {
        const ledger = prepareLedger(
            booksWith([
                entry("buy", "2026-11-03T12:00:00Z", 100, "food"),
                entry("refund", "2026-11-03T14:00:00Z", -30, "food"),
            ]),
            Date.parse("2026-11-04T12:00:00Z")
        );
        const book = calendarOf(ledger, periodOf("2026-11", 1), scope);
        const day = book.kind === "year" ? null : book.days.find((each) => each.day === "2026-11-03");

        expect(book.spent).toBe(70);
        expect(book.categories[0]?.amount).toBe(70);
        expect(day?.spent).toBe(70);
        expect(day?.topCategoryId).toBe("food");
        expect(day?.topCategoryAmount).toBe(70);
    });

    it("breaks a top-category tie by stable category id, not row order", () => {
        const ledger = prepareLedger(
            booksWith(
                [entry("b-buy", "2026-11-05T12:00:00Z", 50, "b"), entry("a-buy", "2026-11-05T14:00:00Z", 50, "a")],
                { categories: [category("b", "Beta"), category("a", "Alpha")] }
            ),
            Date.parse("2026-11-06T12:00:00Z")
        );
        const book = calendarOf(ledger, periodOf("2026-11", 1), scope);
        const day = book.kind === "year" ? null : book.days.find((each) => each.day === "2026-11-05");

        expect(book.categories.map((each) => each.id)).toStrictEqual(["a", "b"]);
        expect(day?.topCategoryId).toBe("a");
    });
});
