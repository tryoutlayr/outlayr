import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { describe, expect, it } from "vite-plus/test";

import type { LedgerBooks } from "@/lib/ledger-books";

import { prepareLedger } from "../../../lib/dashboard-series-ledger";
import { periodOf } from "../../../lib/dashboard-series-period";
import { categoryRow, transactionRow } from "../../../lib/test-ledger";
import { usualSpend } from "./answers";

const at = (iso: string) => Date.parse(iso);
const NOW = at("2026-10-20T15:00:00Z");
const ALL = { accounts: [] } as const;

let sequence = 0;
const envelope = (localId: string) => {
    sequence += 1;
    return { deletedAt: null, deviceId: "device", localId, seq: sequence, updatedAt: 0, userId: "owner" };
};

const category = (localId: string, name: string, color: string | null, parentId: string | null = null) =>
    categoryRow({
        ...envelope(localId),
        color,
        name,
        parentId,
    });

const entry = (localId: string, iso: string, amount: number, categoryId: string) =>
    transactionRow({
        ...envelope(localId),
        accountId: "chase",
        amount,
        amountUsd: amount,
        categoryId,
        date: at(iso),
        day: at(iso),
        recurringType: RECURRING_TYPE.none,
    });

const booksWith = (transactions: LedgerBooks["transactions"], fields: Partial<LedgerBooks> = {}): LedgerBooks => ({
    accounts: [],
    appMeta: [{ key: "timeZone", value: "UTC" }],
    budgetPlans: [],
    budgets: [],
    categories: [category("rent", "Rent", "#e2643f"), category("food", "Groceries", "#4f9d69")],
    exchangeRates: [],
    installmentAllocations: [],
    installmentPlans: [],
    installments: [],
    savingsGoals: [],
    transactionSplits: [],
    mainBudget: [],
    outsideMoves: [],
    outsidePayments: [],
    transactions,
    transfers: [],
    ...fields,
});

const history = [
    entry("jun", "2026-06-20T12:00:00Z", 5, "rent"),
    entry("jul", "2026-07-05T12:00:00Z", 100, "food"),
    entry("aug", "2026-08-05T12:00:00Z", 200, "food"),
    entry("sep", "2026-09-05T12:00:00Z", 300, "food"),
    entry("sep-late", "2026-09-28T12:00:00Z", 9000, "food"),
    entry("sep-rent", "2026-09-01T12:00:00Z", 1850, "rent"),
    entry("oct-rent", "2026-10-01T12:00:00Z", 1850, "rent"),
    entry("oct-food", "2026-10-08T12:00:00Z", 500, "food"),
];

const october = periodOf("2026-10", 1);

describe("usualSpend", () => {
    it("stays empty until three earlier periods have spending", () => {
        const ledger = prepareLedger(booksWith(history.filter((row) => row.date >= at("2026-08-01T00:00:00Z"))), NOW);
        expect(usualSpend(ledger, october, ALL)).toBeNull();
    });

    it("averages the same days of earlier periods and ignores what came after", () => {
        const usual = usualSpend(prepareLedger(booksWith(history), NOW), october, ALL);
        expect(usual?.byCategory.get("food")).toBe(200);
    });

    it("compares a closed period to the whole of each earlier one, even a longer one", () => {
        const ledger = prepareLedger(
            booksWith([
                entry("may", "2026-05-20T12:00:00Z", 5, "rent"),
                entry("aug-last", "2026-08-31T12:00:00Z", 300, "food"),
            ]),
            NOW
        );
        expect(usualSpend(ledger, periodOf("2026-09", 1), ALL)?.byCategory.get("food")).toBe(100);
    });
});
