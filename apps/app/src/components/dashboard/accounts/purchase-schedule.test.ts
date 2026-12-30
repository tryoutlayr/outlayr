import { planPurchase } from "@outlayr/money/installment-purchase";
import { describe, expect, it } from "vite-plus/test";

import { belowPrice, condensedSchedule, dayKey, leftAfterEach } from "./purchase-schedule-math";

const aheadOf = (plan: ReturnType<typeof planPurchase>) =>
    plan.ahead.map((row) => ({ amount: row.amount, dueDay: dayKey(row.dueDate), sequence: row.sequence }));

describe("purchase preview schedule", () => {
    it("puts the leftover cents in the last payment and counts down what is left after each", () => {
        const plan = planPurchase({
            count: 4,
            currency: "USD",
            each: null,
            every: "monthly",
            firstDue: new Date(2027, 0, 19),
            purchaseDay: new Date(2026, 11, 19),
            price: 299.99,
            upfront: 0,
        });
        const view = condensedSchedule({
            ahead: aheadOf(plan),
            currency: "USD",
            paidNow: plan.paidNow,
            price: 299.99,
            total: plan.total,
        });
        expect(view.paid).toBeNull();
        expect(view.head.map((row) => row.amount)).toStrictEqual([74.99, 74.99, 74.99, 75.02]);
        expect(view.head.map((row) => row.leftAfter)).toStrictEqual([225, 150.01, 75.02, 0]);
        expect(view.below).toBe(0);
    });

    it("shows what the upfront pays now and how far below the price a typed payment lands", () => {
        const plan = planPurchase({
            count: 3,
            currency: "USD",
            each: 35,
            every: "days14",
            firstDue: new Date(2027, 0, 2),
            purchaseDay: new Date(2026, 11, 19),
            price: 180,
            upfront: 60,
        });
        const view = condensedSchedule({
            ahead: aheadOf(plan),
            currency: "USD",
            paidNow: plan.paidNow,
            price: 180,
            total: plan.total,
        });
        expect(view.paid).toStrictEqual({ left: 105, payment: 60 });
        expect(view.head.map((row) => row.leftAfter)).toStrictEqual([70, 35, 0]);
        expect(plan.total).toBe(165);
        expect(view.below).toBe(15);
        expect(belowPrice(180, 180, "USD")).toBe(0);
        expect(belowPrice(180, 190, "USD")).toBe(0);
    });

    it("keeps the first and last two rows and sums a mixed middle group", () => {
        const amounts = [10, 10, 10, 12, 10, 10, 10];
        const ahead = amounts.map((amount, index) => ({
            amount,
            dueDay: `2027-01-${String(index + 1).padStart(2, "0")}`,
            sequence: index + 1,
        }));
        expect(leftAfterEach(ahead, "USD")).toStrictEqual([62, 52, 42, 30, 20, 10, 0]);
        const view = condensedSchedule({
            ahead,
            currency: "USD",
            paidNow: 0,
            price: amounts.reduce((sum, amount) => sum + amount, 0),
            total: amounts.reduce((sum, amount) => sum + amount, 0),
        });
        expect(view.head.map((row) => row.sequence)).toStrictEqual([1, 2]);
        expect(view.tail.map((row) => row.sequence)).toStrictEqual([6, 7]);
        expect(view.tail.map((row) => row.leftAfter)).toStrictEqual([10, 0]);
        expect(view.more).toStrictEqual({ amount: 32, count: 3, equal: false });

        const even = condensedSchedule({
            ahead: ahead.map((row) => ({ ...row, amount: 10 })),
            currency: "USD",
            paidNow: 0,
            price: 70,
            total: 70,
        });
        expect(even.more).toStrictEqual({ amount: 10, count: 3, equal: true });
    });
});
