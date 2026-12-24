import type { VoiceQuestion } from "@outlayr/backend/confect/lib/voiceQuestion";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { buildRateTable } from "@outlayr/money/valuation";
import { DEVICE_ZONE } from "@outlayr/money/zoned-calendar";
import { describe, expect, it } from "vite-plus/test";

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
        billed: false,
        kind: "cuota",
        name: "Shoes",
        overdue: false,
        planId: "plan",
        purchase: { amount: 80, date: at(2026, 12, 1), id: purchaseId, note: "Shoes" },
    };
}

const RATES = buildRateTable([]);
const NOW = at(2026, 8, 3, 12);

function ask(
    overrides: Partial<VoiceQuestion>,
    transactions: readonly TransactionWithCategory[],
    dues: readonly DuePayment[] = []
) {
    return buildUpcomingAnswer({
        accountOf: new Map(),
        accounts: [],
        calendar: { firstDayOfMonth: 1, firstWeekday: 1, zone: DEVICE_ZONE },
        categoriesById: new Map(),
        dues,
        language: "en",
        now: NOW,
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
        expect(answer.total).toBe(780);
        expect(totals.map(({ amount }) => amount)).toStrictEqual([-780]);
    });

    it("counts only what was asked about", () => {
        const answer = ask({ matching: "rent" }, [gym, rent]);

        expect(answer.rows.map(({ name }) => name)).toStrictEqual(["Rent"]);
        expect(answer.total).toBe(700);
    });

    it("leaves a late installment out of a month that has not started", () => {
        const late = { ...cuotaDue("late", at(2026, 7, 30), "purchase"), overdue: true } as DuePayment;

        expect(ask({}, [], [late]).count).toBe(1);
        expect(ask({ period: { kind: "calendar", offset: 1, unit: "month" } }, [], [late]).count).toBe(0);
    });
});
