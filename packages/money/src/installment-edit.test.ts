import { describe, expect, it } from "vite-plus/test";

import { editedPlan, planLayout, totalAfter } from "./installment-edit";
import type { EditableInstallment, PlanEdit } from "./installment-edit";
import { planStanding } from "./installments";

const PLAN = "4f1c1d5e-1111-4a52-9d3e-0a4d5b0c0001";
const TODAY = new Date(2026, 0, 10);

const cuota = (sequence: number, amount: number, dueDate: Date, fee = 0): EditableInstallment => ({
    amount,
    dueDate,
    fee,
    id: `row-${sequence}`,
    sequence,
});

/** $300 in 3 monthly installments, with `paid` already in. */
const standing = (
    paid: number,
    rows = [
        cuota(1, 100, new Date(2026, 0, 1)),
        cuota(2, 100, new Date(2026, 1, 1)),
        cuota(3, 100, new Date(2026, 2, 1)),
    ],
    currency = "USD"
) => planStanding(rows, paid, TODAY, currency).rows;

const edit = (change: Partial<PlanEdit>): PlanEdit => ({
    count: 3,
    every: "monthly",
    firstDue: null,
    price: 300,
    ...change,
});

function relaid(...args: Parameters<typeof editedPlan>) {
    const plan = editedPlan(...args);
    if ("problem" in plan) {
        throw new Error(plan.problem.kind);
    }
    return plan;
}

const amounts = (plan: ReturnType<typeof relaid>) => plan.rows.map((row) => row.amount);

describe("a new price", () => {
    it("leaves the paid installment alone and splits the rest to the cent", () => {
        const plan = relaid(PLAN, standing(100), edit({ count: 4, price: 400.01 }), "USD");
        expect(amounts(plan)).toStrictEqual([100, 100, 100, 100.01]);
    });

    it("keeps a partial payment counting toward the new schedule", () => {
        const plan = relaid(PLAN, standing(150), edit({ price: 360 }), "USD");
        expect(amounts(plan)).toStrictEqual([100, 130, 130]);
        const after = planStanding(plan.rows, 150, TODAY, "USD");
        expect(after).toMatchObject({ installmentsPaid: 1, paid: 150, remaining: 210 });
    });

    it("splits yen without inventing decimals", () => {
        const rows = [cuota(1, 100, new Date(2026, 0, 1)), cuota(2, 100, new Date(2026, 1, 1))];
        const plan = relaid(PLAN, standing(100, rows, "JPY"), edit({ count: 4, price: 1100 }), "JPY");
        expect(amounts(plan)).toStrictEqual([100, 333, 333, 334]);
    });

    it("goes no lower than what is paid, late fees aside", () => {
        const rows = [cuota(1, 100, new Date(2026, 0, 1), 10), cuota(2, 100, new Date(2026, 1, 1))];
        const paid = standing(150, rows);
        expect(editedPlan(PLAN, paid, edit({ count: 2, price: 139.99 }), "USD")).toStrictEqual({
            problem: { kind: "price-below-paid", minimum: 140 },
        });
        expect(amounts(relaid(PLAN, paid, edit({ count: 2, price: 140 }), "USD"))).toStrictEqual([100, 40]);
    });

    it("asks for another installment when every one is paid", () => {
        expect(editedPlan(PLAN, standing(300), edit({ price: 350 }), "USD")).toStrictEqual({
            problem: { kind: "all-paid" },
        });
        const plan = relaid(PLAN, standing(300), edit({ count: 4, price: 350 }), "USD");
        expect(plan.rows.at(-1)).toMatchObject({ amount: 50, dueDate: new Date(2026, 3, 1), sequence: 4 });
    });

    it("refuses installments of zero", () => {
        expect(editedPlan(PLAN, standing(100), edit({ price: 100.01 }), "USD")).toStrictEqual({
            problem: { kind: "nothing-left" },
        });
    });
});

describe("a new count", () => {
    it("refuses fewer installments than are paid, a partly paid one included", () => {
        expect(editedPlan(PLAN, standing(150), edit({ count: 1 }), "USD")).toStrictEqual({
            problem: { kind: "count-below-paid", minimum: 2 },
        });
    });

    it("gives an added installment the same id on two devices", () => {
        const [one, other] = [standing(0), standing(100)].map((rows) =>
            relaid(PLAN, rows, edit({ count: 4 }), "USD").rows.at(-1)
        );
        expect(one?.id).toBe(other?.id);
    });

    it("keeps a partly paid installment, then the one a late fee belongs to, and hands over the fee when none can stay", () => {
        const rows = [
            cuota(1, 100, new Date(2026, 0, 1)),
            cuota(2, 100, new Date(2026, 1, 1)),
            cuota(3, 100, new Date(2026, 2, 1), 5),
        ];
        const shorter = relaid(PLAN, standing(100, rows), edit({ count: 2 }), "USD");
        expect(shorter.dropped).toStrictEqual(["row-2"]);
        expect(shorter.rows.at(-1)).toMatchObject({ amount: 200, dueDate: new Date(2026, 1, 1), id: "row-3" });
        const started = relaid(PLAN, standing(150, rows), edit({ count: 2 }), "USD");
        expect(started).toMatchObject({ dropped: ["row-3"], feesTo: "row-2" });
        const closed = relaid(PLAN, standing(100, rows), edit({ count: 1, price: 100 }), "USD");
        expect(closed).toMatchObject({ dropped: ["row-2", "row-3"], feesTo: "row-1" });
    });

    it("aims added monthly dates for the 31st after a short month", () => {
        const rows = [cuota(1, 100, new Date(2026, 0, 31)), cuota(2, 100, new Date(2026, 1, 28))];
        const plan = relaid(PLAN, standing(0, rows), edit({ count: 4, price: 200 }), "USD");
        expect(plan.rows.slice(2).map((row) => row.dueDate)).toStrictEqual([
            new Date(2026, 2, 31),
            new Date(2026, 3, 30),
        ]);
    });
});

describe("new dates", () => {
    const uneven = [
        cuota(1, 50, new Date(2026, 0, 1)),
        cuota(2, 75, new Date(2026, 1, 1)),
        cuota(3, 175, new Date(2026, 2, 1)),
    ];

    it("moves only the pending installments and keeps amounts edited by hand", () => {
        const plan = relaid(
            PLAN,
            standing(50, uneven),
            edit({ every: "weekly", firstDue: new Date(2026, 1, 10) }),
            "USD"
        );
        expect(plan.rows.map((row) => [row.amount, row.dueDate])).toStrictEqual([
            [50, new Date(2026, 0, 1)],
            [75, new Date(2026, 1, 10)],
            [175, new Date(2026, 1, 17)],
        ]);
    });

    it("refuses a date before a paid installment, which would hand its payment to another", () => {
        expect(editedPlan(PLAN, standing(200), edit({ firstDue: new Date(2026, 0, 20) }), "USD")).toMatchObject({
            problem: { kind: "due-before-paid" },
        });
    });
});

describe("totalAfter", () => {
    const after = (from: number, to: number, currency = "USD") =>
        totalAfter(standing(0), { amount: from, currency }, to, "USD");

    it("keeps interest while the price stays, and catches up a plan an old price left behind", () => {
        expect(after(250, 250)).toBe(300);
        expect(after(400, 400)).toBe(400);
        expect(after(250, 280)).toBe(280);
    });

    it("moves in proportion when the purchase is in another currency", () => {
        expect(after(9000, 9000, "VES")).toBe(300);
        expect(after(9000, 10_000, "VES")).toBe(333.33);
    });
});

describe("planLayout", () => {
    it("takes the usual gap for the cadence once a date was moved by hand", () => {
        const biweekly = [new Date(2026, 0, 2), new Date(2026, 0, 16), new Date(2026, 0, 31)];
        const rows = biweekly.map((dueDate, index) => cuota(index + 1, 100, dueDate));
        expect(planLayout(planStanding(rows, 0, TODAY, "USD").rows)).toStrictEqual({
            count: 3,
            every: "days14",
            firstDue: null,
        });
    });
});
