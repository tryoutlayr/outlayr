import { describe, expect, it } from "vite-plus/test";

import { matchingPayments, paidParts, planPurchase, settleParts } from "./installment-purchase";

const NOW = new Date(2026, 11, 28, 15).getTime();
const day = (month: number, date: number) => new Date(2026, month - 1, date);

// Bought November 15 and due monthly from December 15, so the first installment is past due on December 28.
const lastMonth = {
    count: 3,
    currency: "USD",
    each: null,
    every: "monthly",
    firstDue: null,
    price: 300,
    purchaseDay: day(11, 15),
    upfront: 0,
} as const;

const partsOf = (choices: Parameters<typeof planPurchase>[0], fees?: { amount: number; sequence: number }[]) => {
    const { paidBefore, schedule } = planPurchase(choices);
    return paidParts(schedule ?? [], { at: NOW, fees, paidBefore, purchasedAt: choices.purchaseDay.getTime() });
};

const payment = (transferId: string, month: number, date: number, free: number) => ({
    date: day(month, date).getTime(),
    free,
    transferId,
});

describe("planPurchase", () => {
    it("leaves a past-due installment owed until someone says it was paid", () => {
        const plan = planPurchase(lastMonth);
        expect(plan.ahead.map((row) => row.dueDate)).toStrictEqual([
            day(12, 15),
            new Date(2027, 0, 15),
            new Date(2027, 1, 15),
        ]);
        expect(plan).toMatchObject({ paidBefore: 0, paidNow: 0 });
        expect(partsOf(lastMonth)).toStrictEqual([]);
        expect(planPurchase({ ...lastMonth, paidBefore: 1 }).ahead.map((row) => row.sequence)).toStrictEqual([2, 3]);
    });

    it("does not count more installments paid than there are", () => {
        expect(planPurchase({ ...lastMonth, count: 2, paidBefore: 3 })).toMatchObject({ ahead: [], paidBefore: 2 });
    });

    it("tells an upfront that leaves nothing apart from a price under a cent per installment", () => {
        expect(planPurchase({ ...lastMonth, upfront: 300 })).toMatchObject({ schedule: null, upfrontTooHigh: true });
        expect(planPurchase({ ...lastMonth, price: 0.02 })).toMatchObject({
            eachTooSmall: true,
            schedule: null,
            upfrontTooHigh: false,
        });
    });
});

describe("paidParts", () => {
    it("dates the upfront on the purchase and never an installment in the future", () => {
        expect(partsOf({ ...lastMonth, paidBefore: 2, upfront: 60 })).toStrictEqual([
            { amount: 60, date: day(11, 15).getTime() },
            { amount: 80, date: day(12, 15).getTime() },
            { amount: 80, date: NOW },
        ]);
    });

    it("counts the late fee paid with its installment", () => {
        expect(partsOf({ ...lastMonth, paidBefore: 1 }, [{ amount: 5, sequence: 1 }])).toMatchObject([{ amount: 105 }]);
    });
});

describe("settleParts", () => {
    const parts = partsOf({ ...lastMonth, paidBefore: 2, upfront: 60 });

    it("suggests one recorded payment per amount paid, the closest to its day", () => {
        const recorded = [payment("late", 12, 27, 80), payment("first", 12, 14, 80), payment("other", 12, 14, 45)];
        const unrelated = [payment("weeks-off", 11, 28, 80)];
        expect(matchingPayments(parts, recorded, "USD")).toStrictEqual(["first", "late"]);
        expect(matchingPayments(parts.slice(0, 2), recorded, "USD")).toStrictEqual(["first"]);
        expect(matchingPayments(parts, unrelated, "USD")).toStrictEqual([]);
    });

    it("writes outside only what the linked payments do not cover", () => {
        expect(settleParts(parts, [payment("first", 12, 14, 80)], "USD")).toStrictEqual({
            linked: [{ amount: 80, transferId: "first" }],
            outside: [parts[0], parts[2]],
        });
    });

    it("spreads a payment of another amount and never takes more than was paid", () => {
        expect(settleParts(parts, [payment("part", 11, 20, 100.1)], "USD")).toStrictEqual({
            linked: [{ amount: 100.1, transferId: "part" }],
            outside: [{ ...parts[1], amount: 39.9 }, parts[2]],
        });
        expect(settleParts(parts, [payment("big", 11, 20, 900)], "USD")).toStrictEqual({
            linked: [{ amount: 220, transferId: "big" }],
            outside: [],
        });
    });
});
