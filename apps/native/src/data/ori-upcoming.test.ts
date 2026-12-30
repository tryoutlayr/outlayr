import type { VoiceQuestion } from "@outlayr/backend/confect/lib/voiceQuestion";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { partsByEntry } from "@outlayr/money/split";
import type { PartsByEntry } from "@outlayr/money/split";
import { buildRateTable } from "@outlayr/money/valuation";
import { DEVICE_ZONE } from "@outlayr/money/zoned-calendar";
import { describe, expect, it } from "vite-plus/test";

import type { CategoryMeta } from "@/domain/insights";

import type { DuePayment } from "./due-payments";
import { buildUpcomingAnswer } from "./ori-upcoming";
import type { TransactionWithCategory } from "./transactions";
import { upcomingMonth } from "./upcoming-month";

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

function cuotaDue(id: string, dueOn: Date, purchaseId: string, amount = 40): DuePayment {
    return {
        accountId: "visa",
        amount,
        count: 2,
        currency: "USD",
        date: dueOn,
        dueOn,
        id,
        income: false,
        index: 1,
        installmentId: `installment-${id}`,
        billedIn: null,
        kind: "cuota",
        name: "Shoes",
        overdue: false,
        planId: "plan",
        purchase: {
            amount: 80,
            categoryId: null,
            currency: "USD",
            date: at(2026, 12, 1),
            id: purchaseId,
            note: "Shoes",
        },
    };
}

const RATES = buildRateTable([]);
const NOW = at(2026, 8, 3, 12);

function ask(
    overrides: Partial<VoiceQuestion>,
    transactions: readonly TransactionWithCategory[],
    dues: readonly DuePayment[] = [],
    {
        categoriesById = new Map(),
        parts = new Map(),
    }: { categoriesById?: ReadonlyMap<string, CategoryMeta>; parts?: PartsByEntry } = {}
) {
    return buildUpcomingAnswer({
        accountOf: new Map(),
        accounts: [],
        calendar: { firstDayOfMonth: 1, firstWeekday: 1, zone: DEVICE_ZONE },
        categoriesById,
        dues,
        language: "en",
        now: NOW,
        parts,
        question: {
            accountName: null,
            categoryName: null,
            matching: null,
            period: { kind: "calendar", offset: 0, unit: "month" },
            subject: "upcoming",
            ...overrides,
        },
        transactions,
        valuation: { displayCurrency: "USD", rates: RATES },
    });
}

describe("buildUpcomingAnswer", () => {
    const gym = transaction({
        amount: 10,
        amountUsd: 10,
        date: at(2026, 8, 5),
        id: "gym",
        note: "Gym",
        recurringType: RECURRING_TYPE.weekly,
    });
    const rent = transaction({ amount: 700, amountUsd: 700, date: at(2026, 8, 20), id: "rent", note: "Rent" });

    it("totals the month the way the Upcoming screen does, every weekly charge included", () => {
        const dues = [cuotaDue("shoes", at(2026, 8, 12), "purchase")];
        const answer = ask({}, [gym, rent], dues);
        const { totals } = upcomingMonth({
            currency: "USD",
            dues,
            now: NOW,
            offset: 0,
            paid: [],
            rates: RATES,
            transactions: [gym, rent],
        });

        expect(answer.count).toBe(6);
        expect(answer.totals).toStrictEqual([{ amount: 780, currency: "USD" }]);
        expect(totals.map(({ amount }) => amount)).toStrictEqual([-780]);
    });

    it("counts only what was asked about", () => {
        const answer = ask({ matching: "rent" }, [gym, rent]);

        expect(answer.rows.map(({ name }) => name)).toStrictEqual(["Rent"]);
        expect(answer.totals).toStrictEqual([{ amount: 700, currency: "USD" }]);
    });

    it("never adds an installment in another currency to the ledger's total", () => {
        const euros = { ...cuotaDue("shoes", at(2026, 8, 12), "purchase", 500), currency: "EUR" };
        const { rows, totals } = ask({}, [rent], [euros]);

        expect(totals).toStrictEqual([
            { amount: 700, currency: "USD" },
            { amount: 500, currency: "EUR" },
        ]);
        expect(rows.map(({ amount, currency }) => [amount, currency])).toStrictEqual([
            [500, "EUR"],
            [700, "USD"],
        ]);
    });

    it("counts only the part of a split payment that is in the category asked about", () => {
        const food: CategoryMeta = {
            color: null,
            emoji: null,
            icon: null,
            id: "food",
            income: false,
            name: "Food",
            parentId: null,
        };
        const health: CategoryMeta = { ...food, id: "health", name: "Health" };
        const box = transaction({
            amount: 100,
            amountUsd: 100,
            categoryId: "health",
            date: at(2026, 8, 20),
            id: "box",
        });
        const answer = ask({ categoryName: "Food" }, [box], [], {
            categoriesById: new Map([
                ["food", food],
                ["health", health],
            ]),
            parts: partsByEntry([
                { amount: 40, categoryId: "food", transactionId: "box" },
                { amount: 60, categoryId: "health", transactionId: "box" },
            ]),
        });

        expect(answer.count).toBe(1);
        expect(answer.totals).toStrictEqual([{ amount: 40, currency: "USD" }]);
    });

    it("says when one payment is next, however far off, when no period is asked about", () => {
        const yearly = transaction({
            amount: 90,
            amountUsd: 90,
            date: at(2026, 12, 24),
            id: "domain",
            note: "Domain",
            recurringType: RECURRING_TYPE.yearly,
        });
        const dates = (matching: string) =>
            ask({ matching, period: null }, [gym, rent, yearly]).rows.map(({ date }) => date);

        expect(dates("domain")).toStrictEqual([at(2026, 12, 24)]);
        expect(dates("gym")).toStrictEqual([at(2026, 8, 5)]);
    });

    it("leaves a late installment out of a month that has not started", () => {
        const late = { ...cuotaDue("late", at(2026, 7, 30), "purchase"), overdue: true } as DuePayment;

        expect(ask({}, [], [late]).count).toBe(1);
        expect(ask({ period: { kind: "calendar", offset: 1, unit: "month" } }, [], [late]).count).toBe(0);
    });
});
