import type { Doc } from "@outlayr/backend/convex/_generated/dataModel";
import { BUDGET_TYPE } from "@outlayr/money/budget-window";
import { describe, expect, it } from "vite-plus/test";

import type { CategoryBudget } from "../../../lib/dashboard-series";
import { prepareLedger } from "../../../lib/dashboard-series-ledger";
import { periodOf } from "../../../lib/dashboard-series-period";
import {
    accountRow,
    budgetRow,
    categoryRow,
    envelope,
    ledgerBooks,
    transactionRow,
    transactionSplitRow,
} from "../../../lib/test-ledger";
import { budgetRows, budgetTodayShare, categorySpend, everyDay, rangeBudgets, setupState, spendSplit } from "./model";
import { paceCallouts, spendingPace } from "./pace";

const NOW = Date.parse("2026-10-10T15:00:00Z");
const period = { days: 31, from: "2026-10-01", key: "2026-10", to: "2026-10-31" };
const SCOPE = { accounts: [] };

const category = (localId: string, income = false) =>
    categoryRow({
        ...envelope(localId, 1),
        color: "#000000",
        income,
        name: localId,
    });

const entry = (seq: number, day: string, categoryId: string, amount: number, income = false) =>
    transactionRow({
        ...envelope(`entry-${seq}`, seq),
        accountId: "chase",
        amount,
        amountUsd: amount,
        categoryId,
        date: Date.parse(`${day}T12:00:00Z`),
        day: Date.parse(`${day}T00:00:00Z`),
        income,
    });

const account = (localId: string, name: string): Doc<"accounts"> =>
    accountRow({
        ...envelope(localId, 1),
        initialBalanceUsd: 0,
        name,
    });

const ledger = prepareLedger(
    ledgerBooks({
        accounts: [account("chase", "Chase")],
        appMeta: [{ key: "timeZone", value: "UTC" }],
        categories: [category("food"), category("rent"), category("travel"), category("salary", true)],
        transactions: [
            entry(5, "2026-09-05", "travel", 40),
            entry(1, "2026-10-01", "rent", 70),
            entry(2, "2026-10-02", "food", 30),
            entry(3, "2026-10-08", "salary", 500, true),
            entry(4, "2026-10-20", "food", 900),
        ],
    }),
    NOW
);

describe("categorySpend", () => {
    it("counts only the picked categories up to today and shares them against all spending", () => {
        const food = categorySpend(ledger, period, SCOPE, ["food"]);

        expect(food).toMatchObject({ delta: null, prior: 0, share: 0.3, shareChange: 0.3, value: 30 });
    });

    it("compares against the same slice of the month before", () => {
        const travel = categorySpend(ledger, period, SCOPE, ["travel"]);

        expect(travel).toMatchObject({ delta: -1, prior: 40, share: 0, shareChange: -1, value: 0 });
    });
});

describe("spendSplit", () => {
    it("keeps the top categories and the rest summing to the period's total", () => {
        const split = spendSplit(ledger, period, SCOPE, [], 1);

        expect(split.slices.map((slice) => slice.id)).toStrictEqual(["rent"]);
        const [top] = split.slices;
        expect(top?.amount).toBe(70);
        expect(split.rest?.amount).toBe(30);
        expect((top?.amount ?? 0) + (split.rest?.amount ?? 0)).toBe(split.total);
        expect((top?.share ?? 0) + (split.rest?.share ?? 0)).toBeCloseTo(1);
    });
});

describe("everyDay", () => {
    it("averages over the days elapsed and leaves future entries out", () => {
        const days = everyDay(ledger, period, SCOPE, []);

        expect(days.average).toBe(10);
        expect(days.top).toMatchObject({ amount: 70, day: "2026-10-01", topId: "rent" });
        expect(days.runnerUp).toMatchObject({ amount: 30, day: "2026-10-02" });
        expect(days.cells).toHaveLength(31);
    });

    it("offsets a Thursday first by the week start the user set", () => {
        const lead = (firstWeekday: number) => everyDay({ ...ledger, firstWeekday }, period, SCOPE, []).lead;

        expect(lead(1)).toBe(4);
        expect(lead(2)).toBe(3);
    });

    it("skips the top day's repeats in a quarter, so rent each month is not its own runner up", () => {
        const books = {
            ...ledger.books,
            transactions: [
                entry(1, "2026-08-01", "rent", 70),
                entry(2, "2026-09-01", "rent", 70),
                entry(3, "2026-10-01", "rent", 70),
                entry(4, "2026-10-02", "food", 30),
            ],
        };
        const days = everyDay(prepareLedger(books, NOW), periodOf("2026-10/quarter", 1), SCOPE, []);

        expect(days.top).toMatchObject({ amount: 70, day: "2026-08-01" });
        expect(days.runnerUp).toMatchObject({ amount: 30, day: "2026-10-02" });
    });
});

describe("budgetRows", () => {
    const standing = (spent: number, effectiveLimit: number): CategoryBudget => ({
        effectiveLimit,
        exact: true,
        from: "2026-10-01",
        leftOut: [],
        limit: effectiveLimit,
        overBudget: spent > effectiveLimit,
        ownLimit: null,
        period: "monthly",
        remaining: effectiveLimit - spent,
        runOut: null,
        spent,
        to: "2026-10-31",
    });
    const target = (id: string, topId = id) => ({ color: "#767676", id, name: id, topId });
    const flat = {
        budgetTargets: new Map(["rent", "food", "coffee", "gym"].map((id) => [id, target(id)])),
        currency: "USD",
    };

    it("counts a subcategory's spending once when its parent has a budget too", () => {
        const nested = {
            ...flat,
            budgetTargets: new Map([
                ["food", target("food")],
                ["costco", target("costco", "food")],
                ["rent", target("rent")],
            ]),
        };

        const { left, limit } = budgetRows(
            nested,
            new Map([
                ["food", standing(300, 400)],
                ["costco", standing(200, 150)],
                ["rent", standing(1000, 1000)],
            ])
        );

        expect({ left, limit }).toStrictEqual({ left: 100, limit: 1400 });
    });

    it("keeps a subcategory budget in the total when its parent has none", () => {
        const { left, limit } = budgetRows(
            {
                ...flat,
                budgetTargets: new Map([["costco", target("costco", "food")]]),
            },
            new Map([["costco", standing(200, 150)]])
        );

        expect({ left, limit }).toStrictEqual({ left: -50, limit: 150 });
    });

    it("never reads spending as over a limit no rate converts, and still counts the child of one", () => {
        const unpriced = { ...standing(20, 0), overBudget: false, ownLimit: { amount: 900, currency: "VES" } };
        const { left, limit } = budgetRows(
            {
                ...flat,
                budgetTargets: new Map([
                    ["food", target("food")],
                    ["costco", target("costco", "food")],
                ]),
            },
            new Map([
                ["food", unpriced],
                ["costco", standing(10, 50)],
            ])
        );

        expect({ left, limit }).toStrictEqual({ left: 40, limit: 50 });
    });
});

describe("setupState", () => {
    const budget = budgetRow({
        ...envelope("limit", 1),
        amountUsd: 0,
        categoryId: "food",
        startDate: 0,
        type: BUDGET_TYPE.month,
    });
    const setup = (accounts: readonly Doc<"accounts">[], budgets: readonly Doc<"budgets">[], entries: number) =>
        setupState(
            prepareLedger(
                {
                    ...ledger.books,
                    accounts,
                    budgets,
                    transactions: Array.from({ length: entries }, (_, index) =>
                        entry(index + 1, "2026-10-02", "food", 10)
                    ),
                },
                NOW
            )
        );

    it("ends once all three are done, or once the ledger is in real use without them", () => {
        expect(setup([account("chase", "Chase")], [budget], 1)).toBeNull();
        expect(setup([], [], 6)).toBeNull();
        expect(setup([account("chase", "Chase")], [], 6)).toBeNull();
    });
});

describe("rangeBudgets", () => {
    const books = {
        ...ledger.books,
        budgets: [
            budgetRow({
                ...envelope("food-limit", 1),
                amount: 100,
                amountUsd: 100,
                categoryId: "food",
                startDate: Date.parse("2026-08-01T00:00:00Z"),
                type: BUDGET_TYPE.month,
            }),
        ],
        transactions: [
            entry(1, "2026-08-10", "food", 50),
            entry(2, "2026-09-10", "food", 120),
            entry(3, "2026-10-02", "food", 30),
        ],
    };
    const food = (key: string) => rangeBudgets(prepareLedger(books, NOW), periodOf(key, 1)).get("food");

    it("sums each month's limit and spending, so one bad month does not flag the quarter", () => {
        expect(food("2026-10/quarter")).toMatchObject({ limit: 300, overBudget: false, remaining: 100, spent: 200 });
    });

    it("leaves months that have not started out of the limit", () => {
        expect(food("2026-12/quarter")).toMatchObject({ limit: 100, spent: 30 });
    });

    it("reads every budget month a custom range touches up to the range end, so limit and spending cover the same days", () => {
        expect(food("2026-08-15..2026-09-12")).toMatchObject({ limit: 200, spent: 170 });
        expect(food("2026-08-15..2026-09-09")).toMatchObject({ limit: 200, spent: 50 });
    });

    const weekly = {
        ...books,
        budgets: books.budgets.map((row) => ({
            ...row,
            startDate: Date.parse("2026-08-31T00:00:00Z"),
            type: BUDGET_TYPE.week,
        })),
    };

    // Home once read only the week holding each month's end: 3 of a quarter's 13.
    it("counts every week of a quarter once, and a week on its edge whole in the quarter it starts in", () => {
        const read = prepareLedger(
            {
                ...weekly,
                transactions: [
                    entry(1, "2026-03-31", "food", 5),
                    entry(2, "2026-04-02", "food", 7),
                    entry(3, "2026-05-12", "food", 11),
                    entry(4, "2026-07-02", "food", 13),
                    entry(5, "2026-07-08", "food", 17),
                ],
            },
            NOW
        );
        const over = (key: string) => rangeBudgets(read, periodOf(key, 1)).get("food");
        expect(over("2026-03/quarter")).toMatchObject({ from: "2026-01-05", limit: 1300, spent: 12, to: "2026-04-05" });
        expect(over("2026-06/quarter")).toMatchObject({ from: "2026-04-06", limit: 1300, spent: 24, to: "2026-07-05" });
        expect(over("2026-09/quarter")).toMatchObject({ from: "2026-07-06", limit: 1300, spent: 17, to: "2026-10-04" });
    });

    it("counts the running week through today, and the week holding the end of a range none starts in", () => {
        const spent = [...books.transactions, entry(4, "2026-10-06", "food", 9), entry(5, "2026-10-11", "food", 40)];
        const read = prepareLedger({ ...weekly, transactions: spent }, NOW);
        const over = (key: string) => rangeBudgets(read, periodOf(key, 1)).get("food");
        expect(over("2026-12/quarter")).toMatchObject({ from: "2026-10-05", limit: 100, spent: 9, to: "2026-10-11" });
        expect(over("2026-09-30..2026-10-02")).toMatchObject({ from: "2026-09-28", limit: 100, spent: 30 });
    });

    // Stepping on from the 28th that February leaves gave March two windows and the range a fourth limit.
    // Its windows do not meet: one ends on March 27 and the next opens on the 31st.
    it("counts a month once when its budget opens on the 31st, and only spending inside its windows", () => {
        const monthEnd = {
            ...books,
            budgets: books.budgets.map((row) => ({ ...row, startDate: Date.parse("2026-03-31T00:00:00Z") })),
            transactions: [entry(1, "2026-03-29", "food", 12), entry(2, "2026-04-02", "food", 5)],
        };
        const read = rangeBudgets(prepareLedger(monthEnd, NOW), periodOf("2026-01-01..2026-04-28", 1));
        expect(read.get("food")).toMatchObject({ limit: 300, spent: 5 });
    });

    // Santiago's clocks skip midnight on September 6, 2026, so that day opens at 01:00.
    it("keeps a late purchase in its own range when the next day has no midnight", () => {
        const at = Date.parse("2026-09-06T03:30:00Z");
        const daily = {
            ...books,
            appMeta: [{ key: "timeZone", value: "America/Santiago" }],
            budgets: books.budgets.map((row) => ({
                ...row,
                startDate: Date.parse("2026-08-01T04:00:00Z"),
                type: BUDGET_TYPE.day,
            })),
            transactions: [{ ...entry(1, "2026-09-05", "food", 12), date: at }],
        };
        const read = prepareLedger(daily, NOW);
        const over = (key: string) => rangeBudgets(read, periodOf(key, 1)).get("food");
        expect(over("2026-08-01..2026-09-05")).toMatchObject({ limit: 3600, spent: 12, to: "2026-09-05" });
        expect(over("2026-09-06..2026-10-02")).toMatchObject({ from: "2026-09-06", limit: 2700, spent: 0 });
    });

    // The range opens on September 6, so the week before is only read by its carry.
    it.each([
        { created: "2026-08-31T15:00:00Z", remaining: 888 },
        // Created as its week opened, so that week carries too and none before it.
        { created: "2026-08-23T04:00:00Z", remaining: 988 },
    ])("carries a late purchase into a week with no opening midnight, created $created", ({ created, remaining }) => {
        const weeks = {
            ...books,
            appMeta: [{ key: "timeZone", value: "America/Santiago" }],
            budgets: books.budgets.map((row) => ({
                ...row,
                dateCreated: Date.parse(created),
                rollover: true,
                startDate: Date.parse("2026-10-25T03:00:00Z"),
                type: BUDGET_TYPE.week,
            })),
            transactions: [{ ...entry(1, "2026-09-05", "food", 12), date: Date.parse("2026-09-06T03:30:00Z") }],
        };
        const read = prepareLedger(weeks, Date.parse("2026-11-10T15:00:00Z"));
        expect(rangeBudgets(read, periodOf("2026-09-06..2026-10-31", 1)).get("food")).toMatchObject({
            limit: 800,
            remaining,
        });
    });

    // Each month's own limit already holds what the month before left, so summing them counted it again.
    it("carries unspent money into the first month of a range only", () => {
        const carried = prepareLedger(
            {
                ...books,
                budgets: books.budgets.map((row) => ({
                    ...row,
                    dateCreated: Date.parse("2026-07-01T00:00:00Z"),
                    rollover: true,
                })),
            },
            NOW
        );
        const quarter = rangeBudgets(carried, periodOf("2026-10/quarter", 1)).get("food");
        const running = rangeBudgets(carried, periodOf("2026-10", 1)).get("food");
        // July's untouched 100, then three months of 100 against 200 spent.
        expect(quarter).toMatchObject({ effectiveLimit: 400, remaining: 200, spent: 200 });
        expect(running?.remaining).toBe(200);
    });

    it("marks Today on a running month only, since a quarter's summed limit has no single window", () => {
        const at = (key: string) => {
            const read = prepareLedger(books, NOW);
            const range = periodOf(key, 1);
            const standing = rangeBudgets(read, range).get("food");
            return standing && budgetTodayShare(read, range, standing);
        };
        expect(at("2026-10")).toBeCloseTo(10 / 31, 10);
        expect(at("2026-10/quarter")).toBeNull();
        expect(at("2026-10-01..2026-10-05")).toBeNull();
    });
});

describe("spendingPace", () => {
    it("stops both lines at the same elapsed day, omitting later spend, income and unselected parts", () => {
        const books = {
            ...ledger.books,
            transactionSplits: [
                transactionSplitRow({
                    ...envelope("part-1", 1),
                    transactionId: "entry-1",
                    amount: 55,
                    categoryId: "rent",
                    sortOrder: 0,
                }),
                transactionSplitRow({
                    ...envelope("part-2", 2),
                    transactionId: "entry-1",
                    amount: 15,
                    categoryId: "food",
                    sortOrder: 1,
                }),
            ],
            transactions: [
                ...ledger.books.transactions,
                entry(6, "2026-09-11", "food", 100),
                { ...entry(7, "2026-10-02", "food", 250), accountId: "other" },
            ],
        };
        const points = spendingPace(prepareLedger(books, NOW), period, { accounts: ["chase"] }, ["food", "travel"]);
        expect(points[0]).toMatchObject({ spent: 15, previous: 0 });
        expect(points[4]).toMatchObject({ spent: 45, previous: 40 });
        expect(points.at(-1)).toMatchObject({
            day: "2026-10-10",
            priorDay: "2026-09-10",
            spent: 45,
            previous: 40,
        });
    });

    it("includes the last day of a longer closed comparison without borrowing from the next month", () => {
        const books = {
            ...ledger.books,
            transactions: [entry(1, "2026-01-31", "food", 19), entry(2, "2026-02-01", "food", 5)],
        };
        const winter = prepareLedger(books, NOW);
        expect(spendingPace(winter, periodOf("2026-02", 1), SCOPE, []).at(-1)).toMatchObject({
            priorDay: "2026-01-31",
            previous: 19,
            spent: 5,
        });
        expect(spendingPace(winter, periodOf("2026-03", 1), SCOPE, []).at(-1)).toMatchObject({
            priorDay: "2026-02-28",
            previous: 5,
            spent: 0,
        });
    });

    it("keeps long custom range entries in the first plotted bucket ending on or after their day", () => {
        const span = periodOf("2025-01-01..2026-10-10", 1);
        const points = spendingPace(ledger, span, SCOPE, []);
        const before = points.findLast((point) => point.day < "2026-10-01");
        const after = points.find((point) => point.day >= "2026-10-02");
        expect(before?.spent).toBe(40);
        expect(after?.spent).toBe(140);
        expect(points.at(-1)).toMatchObject({ day: ledger.today, spent: 140 });
    });
});

describe("paceCallouts", () => {
    const books = {
        ...ledger.books,
        transactions: [
            entry(10, "2026-10-01", "rent", 200),
            entry(11, "2026-10-01", "food", 20),
            entry(12, "2026-10-02", "food", 50),
            entry(13, "2026-10-03", "travel", 10),
            entry(14, "2026-10-04", "salary", 500, true),
            entry(15, "2026-10-20", "rent", 900),
            entry(16, "2026-09-20", "rent", 900),
        ],
    };
    const paced = prepareLedger(books, NOW);

    it("includes a $0.57 day at exactly 15% of a $3.80 period", () => {
        const boundary = prepareLedger(
            {
                ...books,
                transactions: [entry(10, "2026-10-01", "food", 0.57), entry(11, "2026-10-02", "rent", 3.23)],
            },
            NOW
        );
        expect(paceCallouts(boundary, period, SCOPE, []).map((day) => day.total)).toEqual([0.57, 3.23]);
    });

    it("picks the top two days at least 15% of the period, sorted by day, each with its biggest category", () => {
        expect(paceCallouts(paced, period, SCOPE, [])).toStrictEqual([
            { amount: 200, day: "2026-10-01", topId: "rent", total: 220 },
            { amount: 50, day: "2026-10-02", topId: "food", total: 50 },
        ]);
    });

    it("keeps future days, income and filtered-out categories out of the total and the callouts", () => {
        expect(paceCallouts(paced, period, SCOPE, ["travel"])).toStrictEqual([
            { amount: 10, day: "2026-10-03", topId: "travel", total: 10 },
        ]);
    });
});
