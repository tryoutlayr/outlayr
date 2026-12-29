import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { buildRateTable } from "@outlayr/money/valuation";
import { namedZone, zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { describe, expect, it } from "vite-plus/test";

import type {
    RunwayAccountInput,
    RunwayCuotaDueInput,
    RunwayDebtDueInput,
    RunwayDueInput,
    RunwayGoalInput,
    RunwayInput,
    RunwayLoanInput,
    RunwayTransactionInput,
    RunwayTransferInput,
} from "./runway";
import { projectRunway } from "./runway";

function zoneNamed(name: string): LedgerZone {
    const zone = namedZone(name);
    if (zone === null) {
        throw new Error(`Missing zone ${name}`);
    }
    return zone;
}

const NEW_YORK = zoneNamed("America/New_York");
const NOW = new Date("2026-09-08T16:00:00Z");

function day(zone: LedgerZone, year: number, month: number, date: number): Date {
    return zonedCalendar(zone).at(year, month - 1, date);
}

function account(
    overrides: Partial<RunwayAccountInput> & { id: string; name: string; balance: number }
): RunwayAccountInput {
    return { exact: true, kind: "asset", ...overrides };
}

function transaction(
    overrides: Partial<RunwayTransactionInput> & {
        amount: number;
        date: Date;
        id: string;
        note: string;
    }
): RunwayTransactionInput {
    return {
        accountId: "checking",
        amountUsd: overrides.amount,
        category: null,
        currency: "USD",
        income: false,
        recurringAnchorDay: null,
        recurringCoefficient: 1,
        recurringEndDate: null,
        recurringType: RECURRING_TYPE.none,
        ...overrides,
    };
}

function cuota(
    overrides: Partial<RunwayCuotaDueInput> & {
        accountId?: string;
        amount: number;
        dueOn: Date;
        index: number;
        name: string;
        planId: string;
    }
): RunwayCuotaDueInput {
    return {
        accountId: overrides.accountId ?? "visa",
        billedIn: null,
        count: 3,
        currency: "USD",
        kind: "cuota",
        overdue: false,
        ...overrides,
    };
}

function debt(
    overrides: Partial<RunwayDebtDueInput> & {
        accountId: string;
        amount: number;
        dueOn: Date;
        goalId: string;
        name: string;
    }
): RunwayDebtDueInput {
    return {
        currency: "USD",
        kind: "debt",
        person: false,
        ...overrides,
    };
}

function input(overrides: Partial<RunwayInput> & { zone?: LedgerZone } = {}): RunwayInput {
    return {
        accounts: [],
        currency: "USD",
        dues: [],
        goals: [],
        goalsOn: false,
        loans: [],
        now: NOW,
        overrides: {},
        rates: buildRateTable([]),
        transactions: [],
        transfers: [],
        zone: NEW_YORK,
        ...overrides,
    };
}

const CHECKING = account({ balance: 880, id: "checking", name: "Checking" });
const SAVINGS = account({ balance: 1800, id: "savings", name: "Savings" });
const VISA = account({ balance: 0, id: "visa", kind: "liability", name: "Visa" });

const GOALS: RunwayGoalInput[] = [
    {
        accountId: "savings",
        exact: true,
        id: "emergency",
        name: "Emergency fund",
        saved: 1800,
        target: 5000,
        targetDate: day(NEW_YORK, 2026, 11, 30),
    },
    {
        accountId: "savings",
        exact: true,
        id: "japan",
        name: "Japan trip",
        saved: 800,
        target: 3000,
        targetDate: day(NEW_YORK, 2026, 12, 30),
    },
];

const LEDGER_TRANSACTIONS: RunwayTransactionInput[] = [
    transaction({
        amount: 18,
        date: day(NEW_YORK, 2026, 9, 10),
        id: "netflix",
        note: "Netflix",
        recurringAnchorDay: 10,
        recurringType: RECURRING_TYPE.monthly,
    }),
    transaction({
        amount: 1600,
        date: day(NEW_YORK, 2026, 9, 15),
        id: "payday-15",
        income: true,
        note: "Payday",
        recurringAnchorDay: 15,
        recurringType: RECURRING_TYPE.monthly,
    }),
    transaction({
        amount: 1350,
        date: day(NEW_YORK, 2026, 9, 18),
        id: "rent",
        note: "Rent",
        recurringAnchorDay: 18,
        recurringType: RECURRING_TYPE.monthly,
    }),
    transaction({
        amount: 12,
        date: day(NEW_YORK, 2026, 9, 21),
        id: "spotify",
        note: "Spotify",
        recurringAnchorDay: 21,
        recurringType: RECURRING_TYPE.monthly,
    }),
    transaction({
        amount: 1600,
        date: day(NEW_YORK, 2026, 9, 30),
        id: "payday-30",
        income: true,
        note: "Payday",
        recurringAnchorDay: 30,
        recurringType: RECURRING_TYPE.monthly,
    }),
];

const LEDGER_DUES: RunwayDueInput[] = [
    cuota({
        amount: 48,
        dueOn: day(NEW_YORK, 2026, 9, 12),
        index: 1,
        name: "Phone",
        planId: "phone",
    }),
    cuota({
        amount: 48,
        dueOn: day(NEW_YORK, 2026, 10, 12),
        index: 2,
        name: "Phone",
        planId: "phone",
    }),
    cuota({
        amount: 48,
        dueOn: day(NEW_YORK, 2026, 11, 12),
        index: 3,
        name: "Phone",
        planId: "phone",
    }),
    debt({
        accountId: "loan",
        amount: 90,
        dueOn: day(NEW_YORK, 2026, 9, 14),
        goalId: "debt-goal",
        name: "Loan",
    }),
];

function ledgerInput(goalsOn: boolean): RunwayInput {
    return input({
        accounts: [CHECKING, SAVINGS, VISA],
        dues: LEDGER_DUES,
        goals: GOALS,
        goalsOn,
        transactions: LEDGER_TRANSACTIONS,
    });
}

describe("runway projection", () => {
    it("projects the scheduled ledger across three months", () => {
        const result = projectRunway(ledgerInput(false));

        expect(result.status).toBe("projected");
        expect(result.spending).toBe(880);
        expect(result.accounts.map((row) => [row.id, row.included, row.group])).toStrictEqual([
            ["checking", true, "spending"],
            ["savings", false, "savings"],
        ]);
        expect(result.reserves.map((reserve) => [reserve.goalId, reserve.perPayday])).toStrictEqual([
            ["emergency", 534],
            ["japan", 275],
        ]);

        const [september, october, november] = result.months;
        expect(september?.opening).toBe(880);
        expect(september?.closing).toBe(2562);
        expect(september?.low).toStrictEqual({
            balance: 724,
            date: day(NEW_YORK, 2026, 9, 14),
        });
        expect(september?.income).toBe(3200);
        expect(september?.outflows).toBe(1518);
        expect(october?.closing).toBe(4334);
        expect(november?.closing).toBe(6106);
    });

    it("names a blank-note row by its category and keeps the category on the source", () => {
        const result = projectRunway(
            input({
                accounts: [CHECKING],
                transactions: [
                    transaction({
                        amount: 18,
                        category: "Subscriptions",
                        date: day(NEW_YORK, 2026, 9, 10),
                        id: "netflix",
                        note: "   ",
                    }),
                ],
            })
        );

        expect(result.months[0]?.rows).toMatchObject([
            {
                name: "Subscriptions",
                source: { category: "Subscriptions", id: "netflix", kind: "transaction" },
            },
        ]);
    });

    it("reserves goal contributions on paydays only when goals are on", () => {
        const result = projectRunway(ledgerInput(true));

        expect(result.months.map((month) => month.closing)).toStrictEqual([944, 1098, 1256]);
        expect(result.months[0]?.low).toStrictEqual({
            balance: 153,
            date: day(NEW_YORK, 2026, 9, 21),
        });
        const reserves = result.months.flatMap((month) => month.rows.filter((row) => row.source.kind === "reserve"));
        expect(reserves.map((row) => row.amount)).toStrictEqual([-809, -809, -809, -809, -809, -805]);
    });

    it("goes negative when rent lands before payday", () => {
        const result = projectRunway(
            input({
                accounts: [account({ balance: 100, id: "checking", name: "Checking" })],
                transactions: [
                    transaction({
                        amount: 726,
                        date: day(NEW_YORK, 2026, 9, 10),
                        id: "rent",
                        note: "Rent",
                    }),
                    transaction({
                        amount: 1000,
                        date: day(NEW_YORK, 2026, 9, 20),
                        id: "payday",
                        income: true,
                        note: "Payday",
                    }),
                ],
            })
        );

        expect(result.months[0]?.low).toStrictEqual({
            balance: -626,
            date: day(NEW_YORK, 2026, 9, 10),
        });
    });

    it("does not show a false low when payday and rent share a day", () => {
        const date = day(NEW_YORK, 2026, 9, 10);
        const result = projectRunway(
            input({
                accounts: [account({ balance: 100, id: "checking", name: "Checking" })],
                transactions: [
                    transaction({ amount: 900, date, id: "rent", note: "Rent" }),
                    transaction({
                        amount: 1000,
                        date,
                        id: "payday",
                        income: true,
                        note: "Payday",
                    }),
                ],
            })
        );

        expect(result.months[0]?.rows.map((row) => row.name)).toStrictEqual(["Payday", "Rent"]);
        expect(result.months[0]?.low).toStrictEqual({
            balance: 100,
            date: day(NEW_YORK, 2026, 9, 8),
        });
    });

    it("clamps a 31st schedule in a short month and brings it back in March", () => {
        const now = new Date("2026-01-31T17:00:00Z");
        const result = projectRunway(
            input({
                accounts: [CHECKING],
                now,
                transactions: [
                    transaction({
                        amount: 100,
                        date: day(NEW_YORK, 2026, 1, 15),
                        id: "rent",
                        note: "Rent",
                        recurringAnchorDay: 31,
                        recurringType: RECURRING_TYPE.monthly,
                    }),
                ],
            })
        );

        const dates = result.months.flatMap((month) =>
            month.rows.map((row) => zonedCalendar(NEW_YORK).parts(row.date.getTime()).date)
        );
        expect(dates).toStrictEqual([28, 31]);
    });

    it("assigns entries to ledger months far from UTC", () => {
        const auckland = zoneNamed("Pacific/Auckland");
        const calendar = zonedCalendar(auckland);
        const now = new Date("2026-09-30T11:30:00Z");
        const result = projectRunway(
            input({
                accounts: [CHECKING],
                now,
                transactions: [
                    transaction({
                        amount: 10,
                        date: new Date("2026-09-30T12:00:00Z"),
                        id: "first",
                        note: "First",
                    }),
                    transaction({
                        accountId: null,
                        amount: 20,
                        date: new Date("2026-10-31T10:30:00Z"),
                        id: "october-edge",
                        note: "October edge",
                    }),
                    transaction({
                        accountId: null,
                        amount: 30,
                        date: new Date("2026-10-31T11:30:00Z"),
                        id: "november-edge",
                        note: "November edge",
                    }),
                ],
                zone: auckland,
            })
        );

        expect(result.months[0]?.start).toStrictEqual(calendar.at(2026, 9, 1));
        expect(result.months[0]?.end).toStrictEqual(calendar.at(2026, 10, 1));
        expect(result.months[1]?.start).toStrictEqual(calendar.at(2026, 10, 1));
        expect(result.months[0]?.rows.map((row) => row.name)).toStrictEqual(["First", "October edge"]);
        expect(result.months[1]?.rows.map((row) => row.name)).toStrictEqual(["November edge"]);
        for (const row of result.months.flatMap((month) => month.rows)) {
            expect(row.date).toStrictEqual(calendar.startOfDay(row.date));
        }
    });

    it("counts a card purchase and its card due once", () => {
        const result = projectRunway(
            input({
                accounts: [CHECKING, VISA],
                dues: [
                    {
                        accountId: "visa",
                        amount: 100,
                        currency: "USD",
                        dueOn: day(NEW_YORK, 2026, 9, 12),
                        id: "september",
                        kind: "card",
                        name: "Visa",
                    },
                ],
                transactions: [
                    transaction({
                        accountId: "visa",
                        amount: 100,
                        date: day(NEW_YORK, 2026, 9, 10),
                        id: "coffee",
                        note: "Coffee",
                    }),
                ],
            })
        );

        expect(result.months[0]?.rows).toMatchObject([
            {
                amount: -100,
                name: "Visa",
                source: { accountId: "visa", kind: "card" },
            },
        ]);
    });

    const visaBill = {
        accountId: "visa",
        amount: 100,
        currency: "USD",
        dueOn: day(NEW_YORK, 2026, 9, 12),
        id: "held",
        kind: "card",
        name: "Visa",
    } satisfies RunwayDueInput;
    const payment = (overrides: Partial<RunwayTransferInput> = {}): RunwayTransferInput => ({
        date: new Date("2026-09-10T16:00:00Z"),
        fromAccountId: "checking",
        fromAmount: overrides.toAmount ?? 100,
        fromCurrency: "USD",
        id: "pay-visa",
        note: "Pay Visa",
        plans: [],
        toAccountId: "visa",
        toAmount: 100,
        toCurrency: "USD",
        ...overrides,
    });
    describe("with two statements to pay", () => {
        const newer = { ...visaBill, amount: 40, dueOn: day(NEW_YORK, 2026, 9, 25), id: "newer" };
        const billsAfter = (transfers: RunwayTransferInput[], dues: RunwayDueInput[] = []) =>
            projectRunway(input({ accounts: [CHECKING, VISA], dues: [visaBill, newer, ...dues], transfers }))
                .months[0]?.rows.filter((row) => row.source.kind === "card")
                .map((row) => [row.id, row.amount]);

        it("projects both, and takes a payment off the nearest first, then off the other", () => {
            expect(billsAfter([])).toStrictEqual([
                ["card:held", -100],
                ["card:newer", -40],
            ]);
            expect(billsAfter([payment()])).toStrictEqual([["card:newer", -40]]);
            expect(billsAfter([payment({ toAmount: 140 })])).toStrictEqual([]);
        });

        it("takes an installment's payment off the statement that bills it", () => {
            const phone = cuota({
                amount: 40,
                billedIn: newer.id,
                dueOn: day(NEW_YORK, 2026, 9, 11),
                index: 1,
                name: "Phone",
                planId: "phone",
            });
            const paid = payment({ plans: [{ amount: 40, planId: "phone" }], toAmount: 40 });
            expect(billsAfter([paid], [phone])).toStrictEqual([["card:held", -100]]);
        });
    });

    const septemberOf = (overrides: Partial<RunwayInput>) =>
        projectRunway(input({ accounts: [CHECKING, VISA], ...overrides })).months[0]?.rows.map((row) => [
            row.source.kind,
            zonedCalendar(NEW_YORK).parts(row.date.getTime()).date,
            row.amount,
        ]);

    it("shows a scheduled card payment on its own day and takes it off the bill", () => {
        expect(septemberOf({ dues: [visaBill], transfers: [payment()] })).toStrictEqual([["transfer", 10, -100]]);
        expect(septemberOf({ dues: [visaBill], transfers: [payment({ toAmount: 60 })] })).toStrictEqual([
            ["transfer", 10, -60],
            ["card", 12, -40],
        ]);
        expect(septemberOf({ dues: [visaBill], transfers: [payment({ toAmount: 150 })] })).toStrictEqual([
            ["transfer", 10, -150],
        ]);
    });

    it("leaves the bill standing when the next payment is a month away", () => {
        const result = projectRunway(
            input({
                accounts: [CHECKING, VISA],
                dues: [visaBill],
                transfers: [payment({ date: new Date("2026-10-10T16:00:00Z") })],
            })
        );
        expect(result.months.map((month) => month.outflows)).toStrictEqual([100, 100, 0]);
    });

    it("pays an installment plan from its own payment, not the nearest bill", () => {
        const plan = { amount: 100, count: 2, name: "Phone", planId: "phone" };
        expect(
            septemberOf({
                dues: [
                    visaBill,
                    cuota({ ...plan, dueOn: day(NEW_YORK, 2026, 9, 14), index: 1 }),
                    cuota({ ...plan, dueOn: day(NEW_YORK, 2026, 9, 28), index: 2 }),
                ],
                transfers: [payment({ plans: [{ amount: 100, planId: "phone" }] })],
            })
        ).toStrictEqual([
            ["transfer", 10, -100],
            ["card", 12, -100],
            ["cuota", 28, -100],
        ]);
    });

    it("takes a payment for an installment already on the statement off the statement", () => {
        const plan = { amount: 100, count: 2, name: "Phone", planId: "phone" };
        const result = projectRunway(
            input({
                accounts: [CHECKING, VISA],
                dues: [
                    visaBill,
                    cuota({ ...plan, billedIn: visaBill.id, dueOn: day(NEW_YORK, 2026, 9, 12), index: 1 }),
                    cuota({ ...plan, dueOn: day(NEW_YORK, 2026, 10, 12), index: 2 }),
                ],
                transfers: [payment({ plans: [{ amount: 100, planId: "phone" }] })],
            })
        );
        expect(result.months.map((month) => month.outflows)).toStrictEqual([100, 100, 0]);
    });

    it("matches payments the same way whichever order they are read in", () => {
        const phone = { amount: 100, count: 2, name: "Phone", planId: "phone" };
        const dues = [
            cuota({ ...phone, dueOn: day(NEW_YORK, 2026, 9, 12), index: 1 }),
            cuota({ ...phone, dueOn: day(NEW_YORK, 2026, 10, 12), index: 2 }),
            cuota({ ...phone, dueOn: day(NEW_YORK, 2026, 9, 13), index: 1, planId: "tv" }),
        ];
        const named = payment({ id: "named", plans: [{ amount: 100, planId: "phone" }] });
        const unnamed = payment({ id: "unnamed" });
        for (const transfers of [
            [named, unnamed],
            [unnamed, named],
        ]) {
            const result = projectRunway(input({ accounts: [CHECKING, VISA], dues, transfers }));
            expect(result.months.map((month) => month.outflows)).toStrictEqual([200, 100, 0]);
        }
    });

    it("counts a debt once when its bill, a payment and its payoff share the window", () => {
        const payoff = debt({
            accountId: "visa",
            amount: 300,
            dueOn: day(NEW_YORK, 2026, 9, 20),
            goalId: "clear-visa",
            name: "Visa",
        });
        const later = cuota({
            amount: 50,
            dueOn: day(NEW_YORK, 2026, 9, 25),
            index: 1,
            name: "Phone",
            planId: "phone",
        });
        expect(septemberOf({ dues: [visaBill, payoff, later] })).toStrictEqual([
            ["card", 12, -100],
            ["debt", 20, -200],
        ]);
        expect(septemberOf({ dues: [visaBill, payoff], transfers: [payment({ toAmount: 150 })] })).toStrictEqual([
            ["transfer", 10, -150],
            ["debt", 20, -150],
        ]);
    });

    it("takes a payment just past the last month off a payoff inside it", () => {
        const { months } = projectRunway(
            input({
                dues: [
                    debt({
                        accountId: "visa",
                        amount: 300,
                        dueOn: day(NEW_YORK, 2026, 11, 29),
                        goalId: "clear-visa",
                        name: "Visa",
                    }),
                ],
                transfers: [payment({ date: day(NEW_YORK, 2026, 12, 5), toAmount: 300 })],
            })
        );
        expect(months.flatMap((month) => month.rows)).toStrictEqual([]);
    });

    it("keeps a missed card bill on today", () => {
        expect(septemberOf({ dues: [{ ...visaBill, dueOn: day(NEW_YORK, 2026, 9, 6) }] })).toStrictEqual([
            ["card", 8, -100],
        ]);
    });

    const carLoan: RunwayLoanInput = {
        accountId: "car",
        currency: "USD",
        name: "Car loan",
        owed: 1000,
        payments: [],
        terms: {
            annualRate: 0.12,
            firstDue: day(NEW_YORK, 2026, 9, 12),
            payment: 100,
            paymentDay: 12,
            principal: 1000,
            termMonths: 12,
        },
        trackedSince: day(NEW_YORK, 2026, 9, 1),
    };

    it("counts a scheduled loan payment's principal and interest once", () => {
        const date = new Date("2026-09-11T16:00:00Z");
        const result = projectRunway(
            input({
                accounts: [CHECKING],
                loans: [carLoan],
                transactions: [transaction({ amount: 10, date, id: "interest", note: "Interest" })],
                transfers: [payment({ date, toAccountId: "car", toAmount: 90 })],
            })
        );
        expect(result.months.map((month) => month.outflows)).toStrictEqual([100, 100, 100]);
    });

    it("moves what small payments leave at a loan's end to the next month", () => {
        const last = {
            ...carLoan,
            owed: 100,
            terms: { ...carLoan.terms, annualRate: null, principal: 100, termMonths: 1 },
        };
        const outflowsWith = (toAmount: number, date: number) =>
            projectRunway(
                input({
                    accounts: [CHECKING],
                    loans: [last],
                    transfers: [payment({ date: day(NEW_YORK, 2026, 9, date), toAccountId: "car", toAmount })],
                })
            ).months.map((month) => month.outflows);
        expect(outflowsWith(20, 11)).toStrictEqual([20, 80, 0]);
        expect(outflowsWith(100, 28)).toStrictEqual([100, 0, 0]);
    });

    it("keeps a loan's last installment when a small payment lands past the last month", () => {
        const loan = { ...carLoan, owed: 300, terms: { ...carLoan.terms, termMonths: 3 } };
        const rowsWith = (transfers: RunwayTransferInput[]) =>
            projectRunway(input({ loans: [loan], transfers })).months.flatMap((month) => month.rows);
        const late = payment({ date: day(NEW_YORK, 2026, 12, 5), toAccountId: "car", toAmount: 20 });
        const alone = rowsWith([]);
        expect(alone).toHaveLength(3);
        expect(rowsWith([late])).toStrictEqual(alone);
    });

    it("clears a loan at its payoff and bills nothing after it", () => {
        const result = projectRunway(
            input({
                accounts: [CHECKING],
                dues: [
                    debt({
                        accountId: "car",
                        amount: 1000,
                        dueOn: day(NEW_YORK, 2026, 9, 20),
                        goalId: "clear-car",
                        name: "Car loan",
                    }),
                ],
                loans: [{ ...carLoan, terms: { ...carLoan.terms, annualRate: null } }],
            })
        );
        expect(result.months.map((month) => month.outflows)).toStrictEqual([1000, 0, 0]);
    });

    it("values a foreign entry at the rate it was written with", () => {
        const hotel = transaction({
            amount: 90,
            amountUsd: 100,
            currency: "EUR",
            date: day(NEW_YORK, 2026, 9, 12),
            id: "hotel",
            note: "Hotel",
        });
        expect(septemberOf({ transactions: [hotel] })).toStrictEqual([["transaction", 12, -100]]);
    });

    it("never counts a fixed-yield account as spending on its own", () => {
        const only = { ...CHECKING, interestRate: 0.06 };
        expect(projectRunway(input({ accounts: [only] })).spending).toBe(0);
        expect(projectRunway(input({ accounts: [only], overrides: { checking: true } })).spending).toBe(880);
    });

    it("finds a payday made of several incomes on one day", () => {
        const income = (id: string, amount: number, date: number) =>
            transaction({ amount, date: day(NEW_YORK, 2026, 9, date), id, income: true, note: id });
        const result = projectRunway(
            input({
                accounts: [CHECKING],
                transactions: [income("salary", 1000, 10), income("half", 300, 20), income("rest", 300, 20)],
            })
        );
        expect(result.paydays).toStrictEqual([day(NEW_YORK, 2026, 9, 10), day(NEW_YORK, 2026, 9, 20)]);
    });

    it("marks the forecast inexact when a goal it reserves for has no rate", () => {
        const goals = GOALS.map((goal) => ({ ...goal, exact: false }));
        const exactWith = (goalsOn: boolean) => projectRunway({ ...ledgerInput(goalsOn), goals }).exact;
        expect([exactWith(true), exactWith(false)]).toStrictEqual([false, true]);
    });

    it("reserves only what scheduled transfers will not already add to a goal", () => {
        const goal = {
            accountId: "savings",
            exact: true,
            id: "trip",
            name: "Trip",
            saved: 500,
            target: 600,
            targetDate: day(NEW_YORK, 2026, 9, 30),
        };
        const reservesWith = (toAmount: number) =>
            projectRunway({
                ...ledgerInput(true),
                goals: [goal],
                transfers: [payment({ toAccountId: "savings", toAmount })],
            }).reserves.length;
        expect([reservesWith(100), reservesWith(40)]).toStrictEqual([0, 1]);
    });

    it("spreads a goal years out over the paydays past the listed year", () => {
        const house = {
            accountId: "savings",
            exact: true,
            id: "house",
            name: "House",
            saved: 0,
            target: 24_000,
            targetDate: day(NEW_YORK, 2036, 9, 7),
        };
        // Two paydays a month for ten years.
        expect(projectRunway({ ...ledgerInput(false), goals: [house] }).reserves[0]?.perPayday).toBe(100);
    });

    it("ignores a transfer between two included accounts", () => {
        const other = account({ balance: 200, id: "cash", name: "Cash" });
        const result = projectRunway(
            input({
                accounts: [CHECKING, other],
                overrides: { checking: true },
                transfers: [
                    {
                        date: new Date("2026-09-10T16:00:00Z"),
                        fromAccountId: "checking",
                        fromAmount: 100,
                        fromCurrency: "USD",
                        id: "move",
                        note: "Move",
                        plans: [],
                        toAccountId: "cash",
                        toAmount: 100,
                        toCurrency: "USD",
                    },
                ],
            })
        );

        expect(result.spending).toBe(1080);
        expect(result.months.every((month) => month.rows.length === 0)).toBe(true);
        expect(result.status).toBe("setup");
    });

    it("places an overdue cuota on today", () => {
        const result = projectRunway(
            input({
                accounts: [CHECKING],
                dues: [
                    cuota({
                        amount: 48,
                        dueOn: day(NEW_YORK, 2026, 9, 1),
                        index: 1,
                        name: "Phone",
                        overdue: true,
                        planId: "phone",
                    }),
                ],
            })
        );

        const row = result.months[0]?.rows[0];
        expect(row?.date).toStrictEqual(day(NEW_YORK, 2026, 9, 8));
        expect(row?.source).toStrictEqual({
            count: 3,
            index: 1,
            kind: "cuota",
            overdue: true,
            planId: "phone",
        });
        expect(result.status).toBe("due");
    });

    it("caps a loan's last payment at what is still owed", () => {
        const loan: RunwayLoanInput = {
            accountId: "car",
            currency: "USD",
            name: "Car loan",
            owed: 250,
            payments: [],
            terms: {
                annualRate: null,
                firstDue: day(NEW_YORK, 2026, 9, 15),
                payment: 200,
                paymentDay: 15,
                principal: 500,
                termMonths: 3,
            },
            trackedSince: day(NEW_YORK, 2026, 9, 1),
        };
        const result = projectRunway(
            input({
                accounts: [CHECKING, account({ balance: 0, id: "car", kind: "liability", name: "Car" })],
                loans: [loan],
            })
        );

        const payments = result.months.flatMap((month) =>
            month.rows.flatMap((row) =>
                row.source.kind === "loan" ? [{ date: row.date, amount: row.amount, number: row.source.number }] : []
            )
        );
        expect(payments).toStrictEqual([
            { amount: -200, date: day(NEW_YORK, 2026, 9, 15), number: 1 },
            { amount: -50, date: day(NEW_YORK, 2026, 10, 15), number: 2 },
        ]);
    });

    it("charges a loan's interest and clears the balance with the last payment", () => {
        const result = projectRunway(
            input({
                accounts: [CHECKING],
                loans: [
                    {
                        accountId: "car",
                        currency: "USD",
                        name: "Car loan",
                        owed: 1000,
                        payments: [],
                        terms: {
                            annualRate: 0.12,
                            firstDue: day(NEW_YORK, 2026, 9, 15),
                            payment: 600,
                            paymentDay: 15,
                            principal: 1000,
                            termMonths: 2,
                        },
                        trackedSince: day(NEW_YORK, 2026, 9, 1),
                    },
                ],
            })
        );

        expect(result.months.map((month) => month.outflows)).toStrictEqual([600, 414.1, 0]);
    });

    it("never reserves more for a goal than it still needs", () => {
        const result = projectRunway(
            input({
                accounts: [CHECKING, account({ balance: 0, id: "savings", name: "Savings" })],
                goals: [
                    {
                        accountId: "savings",
                        exact: true,
                        id: "goal",
                        name: "Goal",
                        saved: 0,
                        target: 101,
                        targetDate: day(NEW_YORK, 2026, 9, 30),
                    },
                ],
                goalsOn: true,
                transactions: [
                    transaction({
                        amount: 1000,
                        date: day(NEW_YORK, 2026, 9, 15),
                        id: "pay-15",
                        income: true,
                        note: "Payday",
                    }),
                    transaction({
                        amount: 1000,
                        date: day(NEW_YORK, 2026, 9, 30),
                        id: "pay-30",
                        income: true,
                        note: "Payday",
                    }),
                ],
            })
        );

        expect(result.reserves[0]?.perPayday).toBe(51);
        const reserved = result.months.flatMap((month) =>
            month.rows.filter((row) => row.source.kind === "reserve").map((row) => -row.amount)
        );
        expect(reserved).toStrictEqual([51, 50]);
        expect(reserved.reduce((sum, amount) => sum + amount, 0)).toBe(101);
    });
});
