import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { describe, expect, it } from "vite-plus/test";

import type { DuePayment } from "./due-payments";
import type { TransactionWithCategory } from "./transactions";
import { mergeUpcoming } from "./upcoming-merge";

const at = (year: number, month: number, day: number, hour = 0): Date => new Date(year, month - 1, day, hour);

function transaction(
    overrides: Partial<TransactionWithCategory> & { date: Date; id: string }
): TransactionWithCategory {
    return {
        amount: 9.99,
        amountUsd: 9.99,
        categoryColor: null,
        categoryEmoji: null,
        categoryIcon: null,
        categoryId: null,
        categoryName: null,
        createdBy: null,
        currency: "USD",
        customColor: null,
        day: at(overrides.date.getFullYear(), overrides.date.getMonth() + 1, overrides.date.getDate()),
        emoji: null,
        exchangeRate: null,
        exchangeRateType: null,
        feeForId: null,
        icon: null,
        imageColor: null,
        imageUri: null,
        income: false,
        lent: 0,
        installmentId: null,
        note: "Netflix",
        recurringAnchorDay: null,
        recurringCoefficient: 1,
        recurringEndDate: null,
        recurringType: RECURRING_TYPE.none,
        transferId: null,
        uncleared: false,
        unreviewed: false,
        unsent: false,
        ...overrides,
    };
}

function debtDue(id: string, dueOn: Date, amount = 100): DuePayment {
    return {
        accountId: "loan",
        amount,
        currency: "USD",
        date: dueOn,
        dueOn,
        goalId: `goal-${id}`,
        id,
        income: false,
        kind: "debt",
        name: "Loan",
        person: false,
    };
}

describe("mergeUpcoming", () => {
    it("puts transactions and dues on one date order", () => {
        const entries = mergeUpcoming(
            [transaction({ date: at(2026, 12, 20), id: "late" }), transaction({ date: at(2026, 12, 10), id: "early" })],
            [debtDue("due", at(2026, 12, 15))],
            at(2026, 12, 1)
        );

        expect(entries.map((entry) => entry.id)).toStrictEqual(["early", "due", "late"]);
    });

    it("keeps only what lands inside the window", () => {
        const entries = mergeUpcoming(
            [
                transaction({ date: at(2026, 12, 1), id: "before" }),
                transaction({ date: at(2026, 12, 3), id: "inside" }),
                transaction({ date: at(2026, 12, 9), id: "after" }),
            ],
            [debtDue("due", at(2026, 12, 8))],
            at(2026, 12, 2),
            { from: at(2026, 12, 2), to: at(2026, 12, 9) }
        );

        expect(entries.map((entry) => entry.id)).toStrictEqual(["inside", "due"]);
    });

    it("leaves income and transfers out when only expenses may show", () => {
        const entries = mergeUpcoming(
            [
                transaction({ date: at(2026, 12, 3), id: "expense" }),
                transaction({ date: at(2026, 12, 4), id: "income", income: true }),
                transaction({ date: at(2026, 12, 5), id: "transfer", transferId: "transfer" }),
            ],
            [],
            at(2026, 12, 1),
            { expensesOnly: true }
        );

        expect(entries.map((entry) => entry.id)).toStrictEqual(["expense"]);
    });
});
