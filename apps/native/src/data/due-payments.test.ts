import { planStanding } from "@outlayr/money/installments";
import { describe, expect, it } from "vite-plus/test";

import type { CardDueInput, PayoffDueInput } from "./due-payments";
import { dueBetween, duePayments, listedPayments } from "./due-payments";
import type { InstallmentRow, PlanWithStanding } from "./installments-core";

const NOW = new Date(2026, 11, 15, 12);
const day = (year: number, month: number, date: number) => new Date(year, month - 1, date);

function planWith(
    rows: readonly { amount: number; dueDate: Date; id: string; sequence: number }[],
    overrides: { accountId?: string; id?: string; note?: string; purchaseDate?: Date } = {}
): PlanWithStanding {
    const planId = overrides.id ?? "plan";
    const installments: InstallmentRow[] = rows.map((row) => ({
        ...row,
        fee: 0,
        planId,
    }));
    return {
        outsidePayments: [],
        plan: {
            accountId: overrides.accountId ?? "visa",
            currency: "USD",
            dateCreated: NOW,
            id: planId,
            transactionId: `${planId}-purchase`,
        },
        purchase: {
            amount: 100,
            categoryId: null,
            currency: "USD",
            date: overrides.purchaseDate ?? day(2026, 12, 1),
            id: `${planId}-purchase`,
            note: overrides.note ?? "Shoes",
        },
        standing: planStanding(installments, 0, NOW, "USD"),
    };
}

const VISA_DUE = `card:visa:${day(2026, 12, 5).getTime()}`;

function cardWith(
    overrides: { accountId?: string; closedOn?: Date; due?: number; dueOn?: Date; name?: string } = {}
): CardDueInput {
    const closedOn = overrides.closedOn ?? day(2026, 12, 5);
    const dueOn = overrides.dueOn ?? day(2026, 12, 15);
    return {
        account: {
            currency: "USD",
            id: overrides.accountId ?? "visa",
            kind: "liability",
            name: overrides.name ?? "Visa",
            paymentDay: 15,
            statementDay: 5,
        },
        statement: {
            cycle: {
                closedOn,
                dueOn,
                latestDueOn: day(2027, 1, 14),
                nextCloseOn: day(2027, 1, 5),
                scheduledDueOn: day(2026, 12, 15),
            },
            due: overrides.due ?? 100,
        },
    };
}

function payoffWith(
    overrides: { accountId?: string; kind?: string; owed?: number; targetDate?: Date } = {}
): PayoffDueInput {
    return {
        account: {
            currency: "USD",
            id: overrides.accountId ?? "loan",
            kind: overrides.kind ?? "liability",
            name: "Car loan",
        },
        goalId: `goal-${overrides.accountId ?? "loan"}`,
        owed: overrides.owed ?? 800,
        targetDate: overrides.targetDate ?? day(2026, 12, 20),
    };
}

describe("duePayments", () => {
    it("drops a cuota already billed on the listed card and keeps the next one", () => {
        const plans = [
            planWith([
                { amount: 40, dueDate: day(2026, 12, 10), id: "billed", sequence: 1 },
                { amount: 40, dueDate: day(2027, 1, 10), id: "later", sequence: 2 },
            ]),
        ];
        const dues = duePayments({ cards: [cardWith()], now: NOW, payoffs: [], plans });
        const listed = listedPayments(dues, NOW);

        expect(listed.map((due) => due.id)).toStrictEqual([VISA_DUE, "cuota:later"]);
    });

    it("keeps a billed cuota inside the card when the bank asks for the statement earlier", () => {
        const plans = [planWith([{ amount: 40, dueDate: day(2026, 12, 15), id: "billed", sequence: 1 }])];
        const now = day(2026, 12, 8);
        const cards = [cardWith({ dueOn: day(2026, 12, 12) })];

        const listed = listedPayments(duePayments({ cards, now, payoffs: [], plans }), now);

        expect(listed.map((due) => [due.id, due.dueOn])).toStrictEqual([[VISA_DUE, day(2026, 12, 12)]]);
    });

    it("keeps an unbilled cuota even when another card is listed", () => {
        const plans = [
            planWith(
                [
                    { amount: 40, dueDate: day(2026, 12, 10), id: "billed", sequence: 1 },
                    { amount: 40, dueDate: day(2027, 1, 10), id: "later", sequence: 2 },
                ],
                { accountId: "other" }
            ),
        ];
        const listed = listedPayments(duePayments({ cards: [cardWith()], now: NOW, payoffs: [], plans }), NOW);

        expect(listed.filter((due) => due.kind === "cuota").map((due) => due.id)).toStrictEqual([
            "cuota:billed",
            "cuota:later",
        ]);
    });

    it("keeps a card payment that was missed only for a forecast", () => {
        const input = { cards: [cardWith({ dueOn: day(2026, 12, 1) })], now: NOW, payoffs: [], plans: [] };

        expect(duePayments(input)).toStrictEqual([]);
        expect(duePayments(input, undefined, true).map((due) => due.id)).toStrictEqual([VISA_DUE]);
    });

    it("marks an unpaid row before today as overdue", () => {
        const plans = [planWith([{ amount: 40, dueDate: day(2026, 12, 1), id: "late", sequence: 1 }])];
        const [cuota] = duePayments({ cards: [], now: NOW, payoffs: [], plans });

        expect(cuota?.kind).toBe("cuota");
        expect(cuota?.kind === "cuota" && cuota.overdue).toBe(true);
        expect(cuota?.amount).toBe(40);
    });
});

describe("listedPayments", () => {
    it("lists cuotas through the end of next month across a year end, plus each plan's next one", () => {
        const plans = [
            planWith(
                [
                    { amount: 40, dueDate: day(2026, 12, 20), id: "dec", sequence: 1 },
                    { amount: 40, dueDate: day(2027, 1, 31), id: "jan", sequence: 2 },
                    { amount: 40, dueDate: day(2027, 2, 1), id: "feb", sequence: 3 },
                ],
                { id: "near" }
            ),
            planWith([{ amount: 40, dueDate: day(2027, 2, 10), id: "spring", sequence: 1 }], {
                accountId: "other",
                id: "far",
            }),
        ];
        const listed = listedPayments(duePayments({ cards: [], now: NOW, payoffs: [], plans }), NOW);

        expect(listed.map((due) => due.id)).toStrictEqual(["cuota:dec", "cuota:jan", "cuota:spring"]);
        expect(
            listedPayments(duePayments({ cards: [], now: NOW, payoffs: [], plans }), NOW, undefined, false, 3).map(
                (due) => due.id
            )
        ).toStrictEqual(["cuota:dec", "cuota:jan", "cuota:feb", "cuota:spring"]);
    });
});

describe("dueBetween", () => {
    it("counts an overdue cuota even when the window starts today", () => {
        const plans = [planWith([{ amount: 40, dueDate: day(2026, 12, 1), id: "late", sequence: 1 }])];
        const dues = duePayments({ cards: [], now: NOW, payoffs: [], plans });

        expect(dueBetween(dues, day(2026, 12, 15), day(2027, 1, 1)).map((due) => due.id)).toStrictEqual(["cuota:late"]);
    });

    it("lets a payoff due in the range replace the account's other dues", () => {
        const plans = [
            planWith([{ amount: 40, dueDate: day(2026, 12, 18), id: "cuota", sequence: 1 }], {
                accountId: "loan",
            }),
        ];
        const dues = duePayments({
            cards: [cardWith({ accountId: "loan", dueOn: day(2026, 12, 18) })],
            now: NOW,
            payoffs: [payoffWith()],
            plans,
        });

        const counted = dueBetween(dues, day(2026, 12, 15), day(2027, 1, 1));

        expect(counted.map((due) => due.id)).toStrictEqual(["debt:goal-loan"]);
    });

    it("keeps another account's dues while one account's payoff replaces its own", () => {
        const dues = duePayments({
            cards: [
                cardWith({ accountId: "loan", dueOn: day(2026, 12, 18) }),
                cardWith({ accountId: "visa", dueOn: day(2026, 12, 17) }),
            ],
            now: NOW,
            payoffs: [payoffWith()],
            plans: [],
        });

        expect(dueBetween(dues, day(2026, 12, 15), day(2027, 1, 1)).map((due) => due.id)).toStrictEqual([
            VISA_DUE,
            "debt:goal-loan",
        ]);
    });
});
