import fc from "fast-check";
import { describe, expect, it } from "vite-plus/test";

import { COUNTED_WHOLE, countedParts, readStart, schedulesByPurchase } from "./installments-by-month";
import { allocationsFor } from "./split";

const day = (iso: string) => new Date(`${iso}T04:00:00Z`);

const purchase = {
    amount: 600,
    amountUsd: 600,
    currency: "USD",
    date: new Date("2026-10-08T18:30:00Z"),
    id: "buy",
};
const whole = [{ amount: 600, categoryId: "shopping" }];

const planOf = (amounts: readonly number[], { currency = "USD", upfront = 0 } = {}) =>
    schedulesByPurchase(
        [{ currency, id: "plan", transactionId: "buy" }],
        [
            ...(upfront > 0 ? [{ amount: upfront, dueDate: day("2026-10-08"), planId: "plan", sequence: 0 }] : []),
            ...amounts.map((amount, index) => ({
                amount,
                dueDate: day(`2027-${String(index + 1).padStart(2, "0")}-08`),
                planId: "plan",
                sequence: index + 1,
            })),
        ]
    ).get("buy");

const amountsOf = (parts: ReturnType<typeof countedParts>) =>
    parts.map(({ amount, installment }) => [installment?.sequence ?? "purchase day", amount]);

describe("countedParts", () => {
    it("counts each installment on its due day and the upfront payment on the purchase day", () => {
        const parts = countedParts(purchase, 600, whole, planOf([200, 200], { upfront: 200 }), "USD");
        expect(parts.map(({ amount, date }) => [date.toISOString(), amount])).toStrictEqual([
            ["2026-10-08T18:30:00.000Z", 200],
            ["2027-01-08T04:00:00.000Z", 200],
            ["2027-02-08T04:00:00.000Z", 200],
        ]);
    });

    it("never counts the interest a schedule adds over the price", () => {
        const parts = countedParts(purchase, 600, whole, planOf([220, 220, 220]), "USD");
        expect(amountsOf(parts)).toStrictEqual([
            [1, 200],
            [2, 200],
            [3, 200],
        ]);
    });

    it("leaves the months already counted alone when the pending installments are deleted", () => {
        const parts = countedParts(purchase, 600, whole, planOf([100, 100]), "USD");
        expect(amountsOf(parts)).toStrictEqual([
            ["purchase day", 400],
            [1, 100],
            [2, 100],
        ]);
    });

    it("keeps the cents a rounded schedule misses out of the purchase month", () => {
        const parts = countedParts({ ...purchase, amount: 100 }, 100, whole, planOf([33.33, 33.33, 33.33]), "USD");
        expect(amountsOf(parts)).toStrictEqual([
            [1, 33.33],
            [2, 33.34],
            [3, 33.33],
        ]);
    });

    it("reads the price in the plan's currency from the frozen dollars", () => {
        const bolivares = { ...purchase, amount: 30_000, currency: "VES" };
        const parts = countedParts(
            bolivares,
            30_000,
            [{ amount: 30_000, categoryId: null }],
            planOf([100, 100]),
            "VES"
        );
        expect(amountsOf(parts)).toStrictEqual([
            ["purchase day", 20_000],
            [1, 5000],
            [2, 5000],
        ]);
    });

    it("adds up to the purchase, in total and under each category, whatever the schedule", () => {
        const cents = fc.integer({ max: 5_000_000, min: 1 }).map((minor) => minor / 100);
        fc.assert(
            fc.property(
                cents,
                fc.array(cents, { maxLength: 12, minLength: 1 }),
                fc.array(cents, { maxLength: 4 }),
                fc.constantFrom("USD", "JPY", "KWD"),
                fc.option(cents, { nil: 0 }),
                (value, schedule, split, display, upfront) => {
                    const allocations = allocationsFor(
                        { amount: value, categoryId: "c0" },
                        split.map((amount, index) => ({ amount, categoryId: `c${index}` }))
                    );
                    const parts = countedParts(
                        { ...purchase, amount: value },
                        value,
                        allocations,
                        planOf(schedule, { upfront }),
                        display
                    );
                    expect(parts.reduce((sum, part) => sum + part.amount, 0)).toBeCloseTo(value, 6);
                    for (const [index, { amount }] of allocations.entries()) {
                        const counted = parts.reduce((sum, part) => sum + (part.allocations[index]?.amount ?? 0), 0);
                        expect(counted).toBeCloseTo(amount, 6);
                    }
                    for (const part of parts) {
                        expect(part.allocations.reduce((sum, one) => sum + one.amount, 0)).toBeCloseTo(part.amount, 6);
                    }
                }
            )
        );
    });
});

describe("schedulesByPurchase", () => {
    it("settles on one plan when two devices gave the same purchase one each", () => {
        const plans = [
            { currency: "USD", id: "b", transactionId: "buy" },
            { currency: "USD", id: "a", transactionId: "buy" },
        ];
        const rows = plans.map(({ id }) => ({ amount: 600, dueDate: day("2026-11-08"), planId: id, sequence: 1 }));
        expect(schedulesByPurchase(plans, rows)).toStrictEqual(
            schedulesByPurchase(plans.toReversed(), rows.toReversed())
        );
        expect(schedulesByPurchase(plans, rows).get("buy")?.rows).toHaveLength(1);
    });
});

describe("readStart", () => {
    const dates = new Map([["buy", purchase.date]]);
    const schedules = schedulesByPurchase(
        [{ currency: "USD", id: "plan", transactionId: "buy" }],
        [{ amount: 600, dueDate: day("2026-12-08"), planId: "plan", sequence: 1 }]
    );

    it("reaches back to the whole day of a purchase with an installment due inside the window", () => {
        expect(readStart(day("2026-12-01"), schedules, dates)).toStrictEqual(new Date("2026-10-08T00:00:00Z"));
    });

    it("stays put once everything was due before the window", () => {
        expect(readStart(day("2027-01-01"), schedules, dates)).toStrictEqual(day("2027-01-01"));
        expect(readStart(day("2026-12-01"), COUNTED_WHOLE, dates)).toStrictEqual(day("2026-12-01"));
    });
});
