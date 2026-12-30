import { buildRateTable } from "@outlayr/money/valuation";
import { namedZone } from "@outlayr/money/zoned-calendar";
import { describe, expect, it } from "vite-plus/test";

import { dueWindow, installmentsByAccount, planGap } from "./debts-due";
import { duePayments } from "./due-payments";
import { assemblePlans } from "./installments-core";

// Late evening, when the UTC day is already tomorrow.
const NOW = new Date(2026, 9, 18, 21, 30);
const NO_RATES = buildRateTable([]);

const plan = (id: string, accountId = "cashea") => ({
    accountId,
    currency: "USD",
    dateCreated: new Date(2026, 8, 1),
    id,
    transactionId: `${id}-purchase`,
});

const cuota = (planId: string, sequence: number, dueDate: Date, amount = 30) => ({
    amount,
    dueDate,
    id: `${planId}-${sequence}`,
    planId,
    sequence,
});

function plansOf(rows: ReturnType<typeof cuota>[], paid: Record<string, number>, plans = [plan("shoes")]) {
    return assemblePlans(
        {
            allocationTransfers: [],
            allocations: [],
            fees: [],
            installments: rows,
            outside: [],
            payments: Object.entries(paid).map(([planId, amount]) => ({ paid: amount, planId })),
            plans,
            purchases: [],
        },
        NOW
    );
}

describe("dueWindow", () => {
    it("keeps an installment due today until Caracas midnight even after Madrid rolls over", () => {
        const home = namedZone("America/Caracas");
        const madrid = namedZone("Europe/Madrid");
        if (!home || !madrid) {
            throw new Error("missing Madrid or Caracas zone");
        }
        const now = new Date("2026-03-01T00:30:00+01:00");
        const dueDate = new Date("2026-02-28T04:00:00Z");
        const reads = {
            allocationTransfers: [],
            allocations: [],
            fees: [],
            installments: [cuota("shoes", 1, dueDate)],
            outside: [],
            payments: [],
            plans: [plan("shoes")],
            purchases: [],
        };
        const plans = assemblePlans(reads, now, home);
        expect(assemblePlans(reads, now, madrid)[0]?.standing.next?.overdue).toBe(true);
        expect(dueWindow(plans, now.getTime(), "USD", NO_RATES, home)?.next.standing.overdue).toBe(false);
        expect(duePayments({ cards: [], now, payoffs: [], plans }, home)[0]).toMatchObject({
            dueOn: dueDate,
            overdue: false,
        });
    });

    it("counts what is left of overdue cuotas and those due today through 14 days ahead", () => {
        const plans = plansOf(
            [
                cuota("shoes", 1, new Date(2026, 9, 4)),
                cuota("shoes", 2, new Date(2026, 9, 11)),
                cuota("shoes", 3, new Date(2026, 9, 18)),
                cuota("shoes", 4, new Date(2026, 10, 1)),
                cuota("shoes", 5, new Date(2026, 10, 2)),
            ],
            // Cuota 1 paid, cuota 2 half paid.
            { shoes: 45 }
        );
        const due = dueWindow(plans, NOW.getTime(), "USD", NO_RATES);
        expect(due?.count).toBe(3);
        expect(due?.total).toBe(75);
        expect(due?.next.standing.row.sequence).toBe(2);
    });

    it("is null once everything in the window is paid", () => {
        const plans = plansOf([cuota("shoes", 1, new Date(2026, 9, 18)), cuota("shoes", 2, new Date(2026, 10, 2))], {
            shoes: 30,
        });
        expect(dueWindow(plans, NOW.getTime(), "USD", NO_RATES)).toBeNull();
    });
});

describe("installmentsByAccount", () => {
    it("takes the soonest unpaid cuota across an account's open orders and leaves paid-off ones out", () => {
        const plans = plansOf(
            [
                cuota("shoes", 1, new Date(2026, 9, 24), 15),
                cuota("phone", 1, new Date(2026, 9, 20), 25),
                cuota("done", 1, new Date(2026, 9, 1), 10),
            ],
            { done: 10 },
            [plan("shoes"), plan("phone"), plan("done")]
        );
        const cashea = installmentsByAccount(plans).get("cashea");
        expect(cashea?.next.row.id).toBe("phone-1");
        expect(cashea?.open.map(({ plan: { id } }) => id)).toStrictEqual(["shoes", "phone"]);
    });
});

describe("planGap", () => {
    const app = { currency: "USD", exact: true, installmentApp: true };

    it("is what an app owes above or below its plans", () => {
        expect(planGap({ ...app, owed: 24, remaining: [10, 12] })).toBe(2);
        expect(planGap({ ...app, owed: 18, remaining: [10, 12] })).toBe(-4);
    });

    it("ignores one minor unit of conversion noise per open plan", () => {
        expect(planGap({ ...app, owed: 22.02, remaining: [10, 12] })).toBe(0);
        expect(planGap({ ...app, owed: 22.03, remaining: [10, 12] })).toBe(0.03);
    });

    it("stays quiet without an exact balance, without open plans, or on a card", () => {
        expect(planGap({ ...app, exact: false, owed: 24, remaining: [22] })).toBe(0);
        expect(planGap({ ...app, owed: 24, remaining: [] })).toBe(0);
        expect(planGap({ ...app, installmentApp: false, owed: 24, remaining: [22] })).toBe(0);
    });
});
