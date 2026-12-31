import type { Doc } from "@outlayr/backend/convex/_generated/dataModel";
import { BUDGET_TYPE } from "@outlayr/money/budget-window";
import { accountBalances, ledgerGlance, ledgerOverview } from "@outlayr/money/ledger-view";
import type { LedgerOpening } from "@outlayr/money/ledger-view";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { describe, expect, it } from "vite-plus/test";

import {
    accountEntries,
    accountEntryPage,
    accountsWorth,
    rangeDays,
    spentByCategory,
} from "../components/dashboard/accounts/model";
import { everyDay } from "../components/dashboard/home/model";
import { selectionFlows } from "../components/dashboard/insights/breakdown/model";
import { accountFigures, advanceAccounts } from "./account-view";
import { categoryBudget, categoryBudgets, kpis, priorNetWorth, spendSeries } from "./dashboard-series";
import { cashFlow, categorySpend, monthlyTotals, netWorthHistory } from "./dashboard-series-insights";
import { endOfDay, entriesOnly, periodTotal, prepareLedger } from "./dashboard-series-ledger";
import type { Ledger } from "./dashboard-series-ledger";
import { netWorthPoints } from "./dashboard-series-net-worth";
import { periodOf } from "./dashboard-series-period";
import type { LedgerBooks } from "./ledger-books";
import { pulled } from "./test-convex";
import {
    accountRow,
    budgetRow,
    categoryRow,
    docOf,
    envelope,
    installmentPlanRow,
    installmentRow,
    ledgerBooks,
    outsideMoveRow,
    outsidePaymentRow,
    transactionRow,
    transactionSplitRow,
    transferRow,
} from "./test-ledger";

const at = (iso: string) => Date.parse(iso);
const NOW = at("2026-10-20T15:00:00Z");
const ALL = { accounts: [] } as const;
const ALL_CATEGORIES = { ...ALL, category: null } as const;

const category = (
    localId: string,
    fields: { color: string | null; income?: boolean; name: string; parentId?: string }
) =>
    categoryRow({
        ...envelope(localId),
        ...fields,
    });

const account = (localId: string, name: string, fields: Partial<Doc<"accounts">> = {}) =>
    accountRow({
        ...envelope(localId),
        initialBalanceUsd: 0,
        name,
        ...fields,
    });

interface EntryFields {
    accountId?: string;
    amountUsd?: number | null;
    categoryId?: string | null;
    currency?: string;
    deletedAt?: number | null;
    income?: boolean;
    note?: string;
}

const entry = (localId: string, iso: string, amount: number, fields: EntryFields = {}) =>
    transactionRow({
        ...envelope(localId),
        accountId: "chase",
        amount,
        amountUsd: amount,
        date: at(iso),
        day: at(iso),
        recurringType: RECURRING_TYPE.none,
        ...fields,
    });

const transfer = (localId: string, iso: string, amount: number) =>
    transferRow({
        ...envelope(localId),
        date: at(iso),
        day: at(iso),
        fromAccountId: "chase",
        fromAmount: amount,
        fromAmountUsd: amount,
        toAccountId: "cash",
        toAmount: amount,
        toAmountUsd: amount,
    });

const part = (transactionId: string, categoryId: string, amount: number, sortOrder = 0) =>
    transactionSplitRow({
        ...envelope(`part-${transactionId}-${sortOrder}`),
        amount,
        categoryId,
        sortOrder,
        transactionId,
    });

const budget = (categoryId: string, limit: number) =>
    budgetRow({
        ...envelope(`budget-${categoryId}`),
        amount: limit,
        amountUsd: limit,
        categoryId,
        startDate: at("2026-10-01T04:00:00Z"),
        type: BUDGET_TYPE.month,
    });

const caracas = [{ key: "timeZone", value: "America/Caracas" }];

const books = (fields: Partial<LedgerBooks> = {}): LedgerBooks => ({
    ...ledgerBooks(),
    accounts: [account("chase", "Chase"), account("cash", "Cash")],
    appMeta: caracas,
    categories: [
        category("rent", { color: "#e2643f", name: "Rent" }),
        category("groceries", { color: "#4f9d69", name: "Groceries" }),
        category("costco", { color: null, name: "Costco", parentId: "groceries" }),
        category("paycheck", { color: "#3a9bb5", income: true, name: "Paycheck" }),
        category("refund", { color: "#b58a3a", income: true, name: "Refund" }),
    ],
    ...fields,
});

const october = () =>
    books({
        budgets: [budget("groceries", 150)],
        transactions: [
            entry("jun", "2026-06-20T16:00:00Z", 5, { categoryId: "rent" }),
            entry("jul", "2026-07-05T16:00:00Z", 100, { categoryId: "groceries" }),
            entry("aug", "2026-08-05T16:00:00Z", 200, { categoryId: "groceries" }),
            entry("sep", "2026-09-05T16:00:00Z", 300, { categoryId: "groceries" }),
            entry("sep-rent", "2026-09-01T16:00:00Z", 1850, { categoryId: "rent" }),
            entry("rent", "2026-10-01T16:00:00Z", 1850, { categoryId: "rent" }),
            entry("pay", "2026-10-01T16:00:00Z", 3000, { categoryId: "paycheck", income: true }),
            entry("costco", "2026-10-03T16:00:00Z", 100, { categoryId: "costco", note: "Costco" }),
            entry("costco-cash", "2026-10-05T16:00:00Z", 40, {
                accountId: "cash",
                categoryId: "groceries",
                note: "Costco ",
            }),
            entry("refund", "2026-10-08T16:00:00Z", 25, { categoryId: "refund", income: true }),
            entry("loose", "2026-10-09T16:00:00Z", 10),
            entry("euro", "2026-10-10T16:00:00Z", 50, {
                amountUsd: 54,
                categoryId: "groceries",
                currency: "EUR",
                note: "Whole Foods",
            }),
            entry("deleted", "2026-10-06T16:00:00Z", 999, { categoryId: "rent", deletedAt: 1 }),
            entry("future", "2026-10-25T16:00:00Z", 777, { categoryId: "rent" }),
        ],
        transfers: [transfer("move", "2026-10-12T16:00:00Z", 200)],
    });

const oct = periodOf("2026-10", 1);

describe("an amount no rate converts", () => {
    it("never counts 100 bolívares as $100 in a total or a budget", () => {
        const base = october();
        const spentBefore = kpis(prepareLedger(base, NOW), oct, ALL).spent.value;
        const ledger = prepareLedger(
            {
                ...base,
                budgets: [budget("rent", 1900)],
                transactions: [
                    ...base.transactions,
                    entry("bolivares", "2026-10-11T16:00:00Z", 100, {
                        amountUsd: null,
                        categoryId: "rent",
                        currency: "VES",
                    }),
                ],
            },
            NOW
        );

        expect(kpis(ledger, oct, ALL).spent.value).toBe(spentBefore);
        expect(categoryBudget(ledger, "rent", oct)).toMatchObject({ exact: false, overBudget: false, spent: 1850 });
        expect(ledger.rows.find((row) => row.id === "bolivares")).toMatchObject({
            currency: "VES",
            original: 100,
            unvalued: true,
        });
    });

    it("still counts a converted limit that rounds to zero while an entry has no rate", () => {
        const ledger = prepareLedger(
            books({
                budgets: [{ ...budget("rent", 0.004), amountUsd: 0.004 }],
                transactions: [
                    entry("rent", "2026-10-01T16:00:00Z", 10, { categoryId: "rent" }),
                    entry("won", "2026-10-02T16:00:00Z", 900, { amountUsd: null, categoryId: "rent", currency: "KPW" }),
                ],
            }),
            NOW
        );

        expect(categoryBudget(ledger, "rent", oct)).toMatchObject({ limit: 0, ownLimit: null, remaining: -10 });
    });

    it("does not read a Bs 1,000 budget as $1,000 when no rate reaches it", () => {
        const ledger = prepareLedger(
            books({
                budgets: [{ ...budget("rent", 1000), amountUsd: null, currency: "VES" }],
                transactions: [entry("rent", "2026-10-01T16:00:00Z", 1850, { categoryId: "rent" })],
            }),
            NOW
        );

        expect(categoryBudget(ledger, "rent", oct)).toMatchObject({
            effectiveLimit: 0,
            overBudget: false,
            ownLimit: { amount: 1000, currency: "VES" },
        });
    });
});

describe("the numbers agree with the ledger overview", () => {
    const ledger = prepareLedger(october(), NOW);
    const { summary } = ledgerOverview(october(), NOW);

    it("totals spending and income the way the Log does", () => {
        const { income, spent } = kpis(ledger, oct, ALL);

        expect(spent.value).toBe(summary.spent);
        expect(income.value).toBe(summary.income);
        expect([spent.value, income.value]).toStrictEqual([2054, 3025]);
    });

    it("breaks spending into the same categories, subcategories under their parent", () => {
        const shown = categorySpend(ledger, oct, ALL).map(({ label, value }) => ({ amount: value, category: label }));

        expect(shown).toStrictEqual(summary.spentByCategory);
    });

    it("reads a budget the way the budget list does and finds the day it ran out", () => {
        const [standing] = ledgerOverview(october(), NOW).budgets.categories;
        const groceries = categoryBudget(ledger, "groceries", oct);

        expect(groceries).toMatchObject({
            effectiveLimit: standing?.effectiveLimit,
            overBudget: true,
            remaining: standing?.remaining,
            runOut: { day: "2026-10-10", daysEarly: 21 },
            spent: standing?.spent,
        });
    });
});

describe("what counts", () => {
    it("limits every figure to the chosen accounts", () => {
        const ledger = prepareLedger(october(), NOW);

        expect(kpis(ledger, oct, { accounts: ["cash"] }).spent.value).toBe(40);
        expect(spendSeries(ledger, oct, { accounts: ["cash"], category: null }).spent).toBe(40);
    });

    it("converts into the ledger currency at the entry's day", () => {
        const eur = books({
            appMeta: [...caracas, { key: "currency", value: "EUR" }],
            exchangeRates: [
                docOf<"exchangeRates">({
                    date: "2026-10-01",
                    fetchedAt: 0,
                    quote: "EUR",
                    rate: 0.9,
                    rateType: "official",
                    source: "openexchangerates",
                }),
            ],
            transactions: [entry("coffee", "2026-10-02T16:00:00Z", 100)],
        });

        expect(kpis(prepareLedger(eur, NOW), oct, ALL).spent.value).toBe(90);
    });
});

describe("budgets on any category", () => {
    const ledger = prepareLedger(
        books({
            budgets: [budget("costco", 50), budget("rent", 2000)],
            transactions: [entry("a", "2026-10-03T16:00:00Z", 80, { categoryId: "costco" })],
        }),
        NOW
    );

    it("reads a subcategory's budget from its own spending and a budget with no spending", () => {
        const standings = categoryBudgets(ledger, oct);

        expect(standings.get("costco")).toMatchObject({ overBudget: true, spent: 80 });
        expect(standings.get("rent")).toMatchObject({ overBudget: false, spent: 0 });
    });
});

describe("an account opened partway through the history", () => {
    const opened = prepareLedger(
        books({
            accounts: [
                account("chase", "Chase"),
                account("new", "New", { initialBalance: 10_000, initialBalanceDate: at("2026-09-15T16:00:00Z") }),
                account("zero", "Zero", { initialBalanceDate: at("2026-09-20T16:00:00Z") }),
            ],
            transactions: [entry("early", "2026-08-10T16:00:00Z", 500, { accountId: "zero", income: true })],
        }),
        NOW
    );
    const worth = (key: string) => netWorthHistory(opened, oct, ALL).find((row) => row.key === key)?.netWorth;

    it("joins net worth on the day it opened, and an account without a balance counts from its first entry", () => {
        expect([worth("2026-07"), worth("2026-08"), worth("2026-09")]).toStrictEqual([0, 500, 10_500]);
    });

    it("counts every account today, so the figure matches the accounts list", () => {
        expect(worth("2026-10")).toBe(10_500);
        expect(kpis(opened, oct, ALL).netWorth.value).toBe(10_500);
    });

    it("starts the accounts page's All range at that first entry", () => {
        const zero = prepareLedger(
            books({
                accounts: [account("zero", "Zero", { initialBalanceDate: at("2026-09-20T16:00:00Z") })],
                transactions: [entry("early", "2026-08-10T16:00:00Z", 500, { accountId: "zero", income: true })],
            }),
            NOW
        );
        expect(rangeDays(zero, "all")[0]).toBe("2026-08-31");
    });

    it("starts a month's change from the accounts that existed before it", () => {
        expect(kpis(opened, periodOf("2026-09", 1), ALL).netWorth).toMatchObject({ prior: 500, value: 10_500 });
    });

    it("compares net worth at the end of the prior slice, not the period boundary", () => {
        const year = periodOf("2025-12/year", 1);
        const ledger = prepareLedger(
            books({
                accounts: [
                    account("chase", "Chase", {
                        initialBalance: 1000,
                        initialBalanceDate: at("2024-01-01T12:00:00Z"),
                    }),
                ],
                transactions: [
                    entry("late-last-year", "2024-12-15T02:00:00Z", 40),
                    entry("after-slice", "2024-12-16T12:00:00Z", 100),
                ],
            }),
            at("2025-12-15T15:00:00Z")
        );

        expect(priorNetWorth(ledger, year, ALL)).toBe(960);
        expect(kpis(ledger, year, ALL).netWorth.prior).toBe(860);
    });
});

describe("net worth history labels", () => {
    it("names each point by the period it closes, as the monthly bars do when the month starts on the 25th", () => {
        const payday = prepareLedger(books({ appMeta: [...caracas, { key: "firstDayOfMonth", value: "25" }] }), NOW);
        const history = netWorthHistory(payday, periodOf("2026-09", 25), ALL);

        expect(history.slice(-2).map(({ date, key }) => [date, key])).toStrictEqual([
            ["2026-09-24", "2026-08"],
            ["2026-10-20", "2026-09"],
        ]);
    });
});

describe("deleted categories", () => {
    const filed = (deleted: string) =>
        prepareLedger(
            books({
                categories: [
                    category("groceries", { color: "#4f9d69", name: "Groceries" }),
                    category("costco", { color: null, name: "Costco", parentId: "groceries" }),
                    category("rent", { color: "#e2643f", name: "Rent" }),
                ].map((row) => (row.localId === deleted ? { ...row, deletedAt: 1 } : row)),
                transactions: [
                    entry("a", "2026-10-03T16:00:00Z", 100, { categoryId: "costco" }),
                    entry("b", "2026-10-04T16:00:00Z", 30, { categoryId: "rent" }),
                ],
            }),
            NOW
        );
    const labels = (deleted: string) =>
        categorySpend(filed(deleted), oct, ALL).map(({ label, value }) => [label, value]);

    it("reads entries of a deleted category, and subcategories of a deleted parent, as uncategorized", () => {
        expect(labels("rent")).toStrictEqual([
            ["Groceries", 100],
            ["Uncategorized", 30],
        ]);
        expect(labels("groceries")).toStrictEqual([
            ["Uncategorized", 100],
            ["Rent", 30],
        ]);
    });

    it("opens a budget on a subcategory of a deleted parent where its entries are", () => {
        const ledger = prepareLedger(
            books({
                budgets: [budget("costco", 50)],
                categories: [
                    { ...category("groceries", { color: "#4f9d69", name: "Groceries" }), deletedAt: 1 },
                    category("costco", { color: null, name: "Costco", parentId: "groceries" }),
                ],
                transactions: [entry("a", "2026-10-03T16:00:00Z", 100, { categoryId: "costco" })],
            }),
            NOW
        );

        expect(ledger.budgetTargets.get("costco")?.topId).toBe(ledger.rows[0]?.topId);
    });
});

describe("days and months", () => {
    const lateOctober = at("2026-11-02T15:00:00Z");
    const night = books({ transactions: [entry("late", "2026-11-01T02:00:00Z", 30)] });

    it("puts a late evening in the ledger's zone on its own day, not the next UTC day", () => {
        const ledger = prepareLedger(night, lateOctober);

        expect(kpis(ledger, oct, ALL).spent.value).toBe(30);
        expect(kpis(ledger, periodOf("2026-11", 1), ALL).spent.value).toBe(0);
    });

    it("starts the month on the first day the ledger sets", () => {
        const payday = books({
            appMeta: [...caracas, { key: "firstDayOfMonth", value: "15" }],
            transactions: [entry("before", "2026-10-15T03:00:00Z", 20), entry("on", "2026-10-15T12:00:00Z", 7)],
        });
        const ledger = prepareLedger(payday, lateOctober);

        expect(kpis(ledger, periodOf("2026-09", 15), ALL).spent.value).toBe(20);
        expect(kpis(ledger, periodOf("2026-10", 15), ALL).spent.value).toBe(7);
    });

    it("compares a running month with the same days of the one before", () => {
        const { spent } = kpis(prepareLedger(october(), NOW), oct, ALL);

        expect(spent.prior).toBe(1850 + 300);
        const earlier = prepareLedger(
            books({ transactions: [entry("a", "2026-09-05T16:00:00Z", 100), entry("b", "2026-09-25T16:00:00Z", 900)] }),
            NOW
        );
        expect(kpis(earlier, oct, ALL).spent.prior).toBe(100);
    });
});

describe("a month without income", () => {
    const september = periodOf("2026-09", 1);
    const ledger = prepareLedger(october(), NOW);

    it("draws the whole outflow from savings and keeps nothing", () => {
        const flow = cashFlow(ledger, september, ALL);

        expect(flow.income).toBe(0);
        expect(flow.links.find((link) => link.source === "savings")?.value).toBe(2150);
        expect(flow.nodes.some((node) => node.id === "kept")).toBe(false);
    });

    it("reports no change in income and a negative kept", () => {
        const { income, kept } = kpis(ledger, september, ALL);

        expect([income.value, income.delta, kept.value, kept.share]).toStrictEqual([0, null, -2150, null]);
    });
});

describe("monthly totals for one account", () => {
    it("starts at that account's first entry, not the ledger's", () => {
        const ledger = prepareLedger(
            books({
                accounts: [account("chase", "Chase"), account("cash", "Cash")],
                transactions: [
                    entry("old", "2026-01-10T16:00:00Z", 50, { accountId: "chase" }),
                    entry("new", "2026-09-10T16:00:00Z", 900, { accountId: "cash" }),
                ],
            }),
            NOW
        );

        expect(monthlyTotals(ledger, oct, { accounts: ["cash"] }).map((month) => month.key)).toStrictEqual([
            "2026-09",
            "2026-10",
        ]);
    });
});

describe("an empty ledger", () => {
    const ledger = prepareLedger(ledgerBooks(), NOW);

    it("reads as zeros and empty lists, never throwing", () => {
        const { income, kept, netWorth, spent } = kpis(ledger, oct, ALL);

        expect([income.value, kept.value, netWorth.value, spent.value]).toStrictEqual([0, 0, 0, 0]);
        expect(spendSeries(ledger, oct, ALL_CATEGORIES).categories).toStrictEqual([]);
        expect(categorySpend(ledger, oct, ALL)).toStrictEqual([]);
        expect(cashFlow(ledger, oct, ALL).links).toStrictEqual([]);
        expect(monthlyTotals(ledger, oct, ALL)).toStrictEqual([{ ended: false, income: 0, key: "2026-10", spent: 0 }]);
        expect(netWorthHistory(ledger, oct, ALL)).toHaveLength(12);
    });
});

describe("net worth over time", () => {
    const rate = (quote: string, date: string, value: number) =>
        docOf<"exchangeRates">({
            date,
            fetchedAt: 0,
            quote,
            rate: value,
            rateType: "official",
            source: "openexchangerates",
        });
    it("revalues an unchanged account at a new quote and when a scheduled entry lands", () => {
        const view = { cursor: 2, rows: [] };
        const shelf = books({
            accounts: [account("euro", "Euro", { currency: "EUR", initialBalance: 100 })],
            exchangeRates: [rate("EUR", "2026-10-20", 2)],
            transactions: [entry("due", "2026-10-20T15:00:01Z", 20, { accountId: "euro", currency: "EUR" })],
        });
        const first = accountFigures(view, prepareLedger(shelf, NOW));
        const quoted = { ...shelf, exchangeRates: [rate("EUR", "2026-10-20", 4)] };
        const second = accountFigures(view, prepareLedger(quoted, NOW));
        const landed = accountFigures(view, prepareLedger(quoted, NOW + 1000));
        expect(second.overview.balances.net).not.toBe(first.overview.balances.net);
        expect(second.worth.now?.net).toBe(second.overview.balances.net);
        expect(landed.overview.balances.net).not.toBe(second.overview.balances.net);
        expect(landed.worth.now?.net).toBe(landed.overview.balances.net);
    });

    it("keeps a same-id account when an entry moves and a transfer is deleted", () => {
        const same = pulled("accounts", "shared", 1);
        const view = { cursor: 3, rows: [same, pulled("transactions", "shared", 2), pulled("transfers", "old", 3)] };
        const edited = pulled("transactions", "shared", 4, { fields: { accountId: "other" } });
        const removed = pulled("transfers", "old", 5, { deletedAt: 1 });
        const next = advanceAccounts(view, [edited, removed]);
        expect(next.rows).toStrictEqual([same, edited, removed]);
        expect(next.cursor).toBe(5);
    });

    const replayed = (ledger: Ledger, accounts: readonly string[], instant: number) =>
        accountBalances(
            accounts.length === 0
                ? ledger.books
                : { ...ledger.books, accounts: ledger.books.accounts.filter((row) => accounts.includes(row.localId)) },
            ledger.currency,
            ledger.rates,
            { now: instant, offsetAt: ledger.offsetAt }
        );
    it("includes the first day's income in the change but opens the chart at that day's close", () => {
        const ledger = prepareLedger(
            books({
                transactions: [
                    entry("first", "2026-09-20T16:00:00Z", 100, { income: true }),
                    entry("later", "2026-10-01T16:00:00Z", 50, { income: true }),
                ],
            }),
            NOW
        );
        const worth = accountsWorth(ledger, 30);
        expect(worth.changes.get("chase")).toBe(150);
        expect(worth.before?.net).toBe(100);
        expect(worth.now?.net).toBe(150);
        const line = worth.recent.get("chase");
        expect([line?.length, line?.[0], line?.[10], line?.[11], line?.at(-1)]).toStrictEqual([31, 100, 100, 150, 150]);
    });

    it("keeps a row with no currency apart from one with an empty code", () => {
        const on = "2026-10-03T16:00:00Z";
        const ledger = prepareLedger(
            books({
                transactions: [
                    { ...entry("none", on, 10, { accountId: "chase" }), currency: null },
                    { ...entry("empty", on, 7, { accountId: "chase" }), currency: "" },
                ],
            }),
            NOW
        );
        const [point] = netWorthPoints(ledger, { accounts: [] }, [NOW]);

        expect(point?.net).toBe(replayed(ledger, [], NOW).net);
    });

    it("counts a person who owes you in own but not in what the accounts hold", () => {
        const ledger = prepareLedger(
            books({
                accounts: [
                    account("chase", "Chase", { initialBalance: 100 }),
                    account("ana", "Ana", { initialBalance: 50, kind: "person" }),
                ],
            }),
            NOW
        );

        const [point] = netWorthPoints(ledger, ALL, [NOW]);

        expect([point?.own, point?.held]).toStrictEqual([150, 100]);
    });

    const newYork = [{ key: "timeZone", value: "America/New_York" }];
    const world = (currency: string) =>
        books({
            accounts: [
                account("chase", "Chase", { initialBalance: 1200.5, sortOrder: 0 }),
                account("euro", "Euro", { currency: "EUR", initialBalance: 800, sortOrder: 1 }),
                account("card", "Card", { initialBalance: -150, sortOrder: 2 }),
            ],
            appMeta: [...newYork, { key: "currency", value: currency }],
            exchangeRates: [
                rate("EUR", "2026-01-01", 0.9),
                rate("EUR", "2026-06-01", 0.95),
                rate("EUR", "2026-10-15", 0.88),
                rate("MXN", "2026-01-01", 18),
            ],
            installmentAllocations: [],
            installmentPlans: [
                installmentPlanRow({
                    ...envelope("plan"),
                    accountId: "card",
                    transactionId: "t",
                }),
            ],
            outsideMoves: [
                outsideMoveRow({
                    ...envelope("move"),
                    accountId: "euro",
                    amount: 40.25,
                    amountUsd: 44,
                    date: at("2026-11-01T05:30:00Z"),
                }),
            ],
            outsidePayments: [
                outsidePaymentRow({
                    ...envelope("paid"),
                    amount: 33.33,
                    amountUsd: 33.33,
                    date: at("2026-03-08T07:00:00Z"),
                    planId: "plan",
                }),
            ],
            transactions: [
                entry("a", "2026-03-08T06:59:00Z", 19.99, { accountId: "chase" }),
                entry("b", "2026-03-08T07:00:00Z", 1500, { accountId: "chase", income: true }),
                entry("c", "2026-03-09T03:59:59Z", 7.1, { accountId: "euro", amountUsd: 7.9, currency: "EUR" }),
                entry("d", "2026-03-09T04:00:00Z", 12.34, { accountId: "card" }),
                entry("e", "2026-10-31T23:00:00Z", 64.2, { accountId: "euro", amountUsd: 71, currency: "EUR" }),
                entry("f", "2026-11-01T05:30:00Z", 410, { accountId: "chase", amountUsd: 22, currency: "MXN" }),
                entry("g", "2026-11-01T06:30:00Z", 88.88, { accountId: "chase", income: true }),
                entry("h", "2026-11-02T04:59:59Z", 3.5, { accountId: "chase", amountUsd: null, currency: "MXN" }),
                entry("i", "2026-11-02T05:00:00Z", 45, {
                    accountId: "euro",
                    amountUsd: 49,
                    currency: "EUR",
                    income: true,
                }),
                ...[0, 1, 2, 3, 4].map((minute) =>
                    entry(`cent-${minute}`, `2026-10-20T10:0${minute}:00Z`, 0.01, {
                        accountId: "euro",
                        amountUsd: 0.01,
                    })
                ),
                entry("gone", "2026-11-01T12:00:00Z", 999, { accountId: "chase", deletedAt: 1 }),
                entry("loose", "2026-11-01T12:00:00Z", 10, { accountId: undefined }),
            ],
            transfers: [
                {
                    ...transfer("swap", "2026-03-08T07:00:00Z", 100),
                    fromAccountId: "chase",
                    toAccountId: "euro",
                    toAmount: 91,
                    toAmountUsd: 100,
                    toCurrency: "EUR",
                },
                { ...transfer("pay-card", "2026-11-01T06:00:00Z", 60.6), fromAccountId: "chase", toAccountId: "card" },
            ],
        });
    const days = ["2026-03-07", "2026-03-08", "2026-03-09", "2026-10-31", "2026-11-01", "2026-11-02", "2026-11-03"];
    const instantsOf = (ledger: Ledger) => [
        ...days.map((day) => endOfDay(ledger, day)),
        ledger.now,
        endOfDay(ledger, days[0] ?? "") - 1,
    ];

    it.each([
        { accounts: [], currency: "USD" },
        { accounts: [], currency: "EUR" },
        { accounts: ["chase", "euro"], currency: "USD" },
        { accounts: ["card"], currency: "EUR" },
    ])(
        "matches replaying the balances at each date, in $currency for $accounts across both DST changes",
        ({ accounts, currency }) => {
            const ledger = prepareLedger(world(currency), NOW);
            const instants = instantsOf(ledger).toReversed();

            const points = netWorthPoints(ledger, { accounts }, instants);

            expect(points.map((point) => point.net)).toStrictEqual(
                instants.map((instant) => replayed(ledger, accounts, instant).net)
            );
            expect(points.map((point) => point.accounts.map((each) => each.balance))).toStrictEqual(
                instants.map((instant) =>
                    replayed(ledger, accounts, instant).accounts.map((each) => each.balanceInMainCurrency)
                )
            );
        }
    );
});

it("counts the whole period without truncating account details after the dock shows its newest entries", () => {
    const ledger = prepareLedger(
        books({
            accounts: [account("chase", "Chase")],
            transactions: [
                entry("old", "2026-10-02T16:00:00Z", 12),
                entry("new", "2026-10-10T16:00:00Z", 24),
                entry("excluded", "2026-09-30T16:00:00Z", 36),
            ],
        }),
        NOW
    );
    const range = [ledger, "chase", "2026-10-01", "2026-10-31"] as const;
    const page = accountEntryPage(...range, 1);
    expect(page.total).toBe(2);
    expect(page.rows.map((row) => row.rowId)).toStrictEqual(["new"]);
    expect(accountEntries(...range).map((row) => row.rowId)).toStrictEqual(["new", "old"]);
});

describe("a transfer between currencies on an account's entries", () => {
    it("books each leg at its own frozen value", () => {
        const ledger = prepareLedger(
            books({
                accounts: [account("chase", "Chase"), account("cash", "Cash", { currency: "EUR" })],
                transfers: [
                    {
                        ...transfer("t", "2026-10-10T16:00:00Z", 100),
                        toAmount: 90,
                        toAmountUsd: 98,
                        toCurrency: "EUR",
                    },
                ],
            }),
            NOW
        );
        const main = (id: string) => accountEntries(ledger, id, "2026-10-01", "2026-10-31")[0]?.main;
        expect([main("chase"), main("cash")]).toStrictEqual([-100, 98]);
    });
});

describe("spentByCategory", () => {
    it("adds an account's spending in its own currency", () => {
        const ledger = prepareLedger(
            books({
                accounts: [account("euro", "Euro", { currency: "EUR" })],
                categories: [category("food", { color: null, name: "Food" })],
                transactions: [
                    entry("e", "2026-10-10T16:00:00Z", 90, {
                        accountId: "euro",
                        amountUsd: 98,
                        categoryId: "food",
                        currency: "EUR",
                    }),
                ],
            }),
            NOW
        );
        expect(spentByCategory(ledger, "euro", "2026-10-01", "2026-10-31").map((share) => share.value)).toStrictEqual([
            90,
        ]);
    });

    it("rolls subcategories up to their parent, split or not", () => {
        const ledger = prepareLedger(
            books({
                accounts: [account("cash", "Cash")],
                categories: [
                    category("food", { color: null, name: "Food" }),
                    category("market", { color: null, name: "Market", parentId: "food" }),
                    category("home", { color: null, name: "Home" }),
                ],
                transactionSplits: [part("run", "market", 70, 0), part("run", "home", 30, 1)],
                transactions: [
                    entry("run", "2026-10-04T16:00:00Z", 100, { accountId: "cash", categoryId: "home" }),
                    entry("fruit", "2026-10-05T16:00:00Z", 5, { accountId: "cash", categoryId: "market" }),
                ],
            }),
            NOW
        );
        expect(
            spentByCategory(ledger, "cash", "2026-10-01", "2026-10-31").map(({ id, value }) => [id, value])
        ).toStrictEqual([
            ["food", 75],
            ["home", 30],
        ]);
    });
});

describe("purchases counted by installment", () => {
    const due = (planId: string, sequence: number, iso: string, amount: number) =>
        installmentRow({ ...envelope(`${planId}-${sequence}`), amount, dueDate: at(iso), planId, sequence });
    const financed = (installmentsByMonth: boolean) =>
        books({
            accounts: [account("chase", "Chase"), account("klarna", "Klarna", { currency: "EUR" })],
            appMeta: [...caracas, { key: "installmentsByMonth", value: String(installmentsByMonth) }],
            budgets: [budget("groceries", 150)],
            installmentPlans: [
                installmentPlanRow({ ...envelope("sofa-plan"), accountId: "klarna", transactionId: "sofa" }),
                installmentPlanRow({ ...envelope("phone-plan"), accountId: "chase", transactionId: "phone" }),
            ],
            installments: [
                // Still September 30 in Caracas.
                due("sofa-plan", 1, "2026-10-01T02:00:00Z", 33.34),
                due("sofa-plan", 2, "2026-10-15T16:00:00Z", 33.34),
                due("sofa-plan", 3, "2026-11-15T16:00:00Z", 33.33),
                due("phone-plan", 0, "2026-10-05T16:00:00Z", 60),
                due("phone-plan", 1, "2026-10-12T16:00:00Z", 60),
                due("phone-plan", 2, "2026-10-19T16:00:00Z", 60),
                due("phone-plan", 3, "2026-10-26T16:00:00Z", 60),
            ],
            transactionSplits: [part("sofa", "rent", 60), part("sofa", "costco", 40.01, 1)],
            transactions: [
                entry("sofa", "2026-08-15T16:00:00Z", 100.01, {
                    accountId: "klarna",
                    amountUsd: 110.03,
                    categoryId: "rent",
                    currency: "EUR",
                }),
                entry("phone", "2026-10-05T16:00:00Z", 240, { categoryId: "groceries" }),
            ],
        });

    it("agrees with the ledger overview on a split purchase, another currency and the ledger's days", () => {
        const all = financed(true);
        const ledger = prepareLedger(all, NOW);
        const { budgets, summary } = ledgerOverview(all, NOW);

        expect(kpis(ledger, oct, ALL).spent.value).toBe(216.68);
        expect(summary.spent).toBe(216.68);
        expect(
            categorySpend(ledger, oct, ALL).map(({ label, value }) => ({ amount: value, category: label }))
        ).toStrictEqual(summary.spentByCategory);
        expect(
            everyDay(ledger, oct, ALL, [])
                .cells.filter((cell) => cell.amount > 0)
                .map(({ amount, day }) => ({ amount, date: day }))
        ).toStrictEqual(summary.spentByDay);
        expect(categoryBudget(ledger, "groceries", oct)?.spent).toBe(budgets.categories[0]?.spent);
    });

    it("leaves entries and net worth alone and advances the clock when the next installment falls due", () => {
        const counted = prepareLedger(financed(true), NOW);
        const whole = prepareLedger(financed(false), NOW);

        expect(counted.rows.map(({ amount, day, id }) => [id, amount, day])).toStrictEqual(
            whole.rows.map(({ amount, day, id }) => [id, amount, day])
        );
        expect(kpis(counted, oct, ALL).netWorth).toStrictEqual(kpis(whole, oct, ALL).netWorth);
        expect(counted.nextInstallmentAt).toBe(at("2026-10-26T16:00:00Z"));
    });

    it("totals the whole purchase for the entries-only picker and installments for the spending ledger", () => {
        const counted = prepareLedger(financed(true), NOW);
        const whole = prepareLedger(financed(false), NOW);

        expect(periodTotal(entriesOnly(counted), ALL, oct, false)).toBe(periodTotal(whole, ALL, oct, false));
        expect(periodTotal(counted, ALL, oct, false)).not.toBe(periodTotal(whole, ALL, oct, false));
    });
});

describe("an entry split across categories", () => {
    const split = (parts: readonly (readonly [string, number])[]) =>
        prepareLedger(
            books({
                categories: [
                    category("groceries", { color: null, name: "Groceries" }),
                    category("home", { color: null, name: "Home" }),
                ],
                transactionSplits: parts.map(([categoryId, amount], index) => part("run", categoryId, amount, index)),
                transactions: [entry("run", "2026-10-04T16:00:00Z", 100, { categoryId: "groceries" })],
            }),
            NOW
        );

    it("counts each part under its own category and the whole entry everywhere else", () => {
        const ledger = split([
            ["groceries", 70],
            ["home", 30],
        ]);

        expect(kpis(ledger, oct, ALL).spent.value).toBe(100);
        expect(categorySpend(ledger, oct, ALL).map(({ label, value }) => [label, value])).toStrictEqual([
            ["Groceries", 70],
            ["Home", 30],
        ]);
        const day = everyDay(ledger, oct, ALL, []).cells.find((cell) => cell.day === "2026-10-04");
        expect(day?.amount).toBe(100);
    });

    it("gives a category's merchants only the part filed under it", () => {
        const ledger = split([
            ["groceries", 70],
            ["home", 30],
        ]);
        const flows = selectionFlows(
            ledger,
            ALL,
            oct.from,
            oct.to,
            { category: "home", dimension: "merchant", metric: "spent" },
            { links: [], tags: [] },
            "uncategorized:home"
        );

        expect(flows.map(({ value }) => value)).toStrictEqual([30]);
    });
});

describe("a ledger rebuilt after one table changes", () => {
    const eurRate = (date: string, value: number) =>
        docOf<"exchangeRates">({
            date,
            fetchedAt: 0,
            quote: "EUR",
            rate: value,
            rateType: "official",
            source: "openexchangerates",
        });
    const outsidePayment = (amount: number) =>
        outsidePaymentRow({
            ...envelope("paid"),
            amount,
            amountUsd: amount,
            date: at("2026-10-04T16:00:00Z"),
            planId: "plan",
        });
    const base = (): LedgerBooks => ({
        ...october(),
        appMeta: [...caracas, { key: "currency", value: "EUR" }],
        exchangeRates: [eurRate("2026-01-01", 0.9)],
        installmentPlans: [
            installmentPlanRow({
                ...envelope("plan"),
                accountId: "chase",
                transactionId: "rent",
            }),
        ],
        outsidePayments: [outsidePayment(30)],
    });
    const opening: LedgerOpening = {
        cells: [
            {
                accountId: "chase",
                amount: 500,
                amountUsd: 500,
                count: 1,
                currencyCode: "USD",
                dateKey: "2026-06-01",
                income: true,
                unconvertedAmount: 0,
                unconvertedCount: 0,
            },
        ],
        cutoff: at("2026-07-01T04:00:00Z"),
    };
    // Copies of every table share no cache entry with the edited books, so they compute from scratch.
    const fromScratch = (shelf: LedgerBooks): LedgerBooks => ({
        accounts: [...shelf.accounts],
        appMeta: [...shelf.appMeta],
        budgetPlans: [...shelf.budgetPlans],
        budgets: [...shelf.budgets],
        categories: [...shelf.categories],
        exchangeRates: [...shelf.exchangeRates],
        installmentAllocations: [...shelf.installmentAllocations],
        installmentPlans: [...shelf.installmentPlans],
        installments: [...shelf.installments],
        mainBudget: [...shelf.mainBudget],
        outsideMoves: [...shelf.outsideMoves],
        outsidePayments: [...shelf.outsidePayments],
        savingsGoals: [...shelf.savingsGoals],
        transactionSplits: [...shelf.transactionSplits],
        transactions: [...shelf.transactions],
        transfers: [...shelf.transfers],
    });
    const figures = ({ books: _books, limitRates: _limitRates, offsetAt: _offsetAt, rates: _rates, ...rest }: Ledger) =>
        rest;

    it.each([
        [
            "a category",
            (shelf: LedgerBooks) => ({
                ...shelf,
                categories: shelf.categories.map((row) =>
                    row.localId === "groceries" ? { ...row, name: "Food", color: "#000000" } : row
                ),
            }),
        ],
        [
            "a subcategory's parent",
            (shelf: LedgerBooks) => ({
                ...shelf,
                categories: shelf.categories.map((row) =>
                    row.localId === "costco" ? { ...row, parentId: "rent" } : row
                ),
            }),
        ],
        [
            "a split",
            (shelf: LedgerBooks) => ({
                ...shelf,
                transactionSplits: [part("rent", "groceries", 1000), part("rent", "rent", 850, 1)],
            }),
        ],
        ["a budget", (shelf: LedgerBooks) => ({ ...shelf, budgets: [budget("rent", 2000)] })],
        ["a rate", (shelf: LedgerBooks) => ({ ...shelf, exchangeRates: [eurRate("2026-01-01", 0.5)] })],
        [
            "an account",
            (shelf: LedgerBooks) => ({
                ...shelf,
                accounts: [...shelf.accounts, account("euro", "Euro", { currency: "EUR", initialBalance: 50 })],
            }),
        ],
        [
            "a transfer",
            (shelf: LedgerBooks) => ({ ...shelf, transfers: [transfer("move", "2026-10-12T16:00:00Z", 300)] }),
        ],
        [
            "an installment plan",
            (shelf: LedgerBooks) => ({
                ...shelf,
                installmentPlans: shelf.installmentPlans.map((row) => ({ ...row, accountId: "cash" })),
            }),
        ],
        ["an outside payment", (shelf: LedgerBooks) => ({ ...shelf, outsidePayments: [outsidePayment(45)] })],
        [
            "an outside move",
            (shelf: LedgerBooks) => ({
                ...shelf,
                outsideMoves: [
                    outsideMoveRow({
                        ...envelope("move"),
                        accountId: "cash",
                        amount: 12,
                        amountUsd: 12,
                        date: at("2026-10-07T16:00:00Z"),
                    }),
                ],
            }),
        ],
        ["the ledger currency", (shelf: LedgerBooks) => ({ ...shelf, appMeta: caracas })],
        [
            "the time zone",
            (shelf: LedgerBooks) => ({
                ...shelf,
                appMeta: [
                    { key: "timeZone", value: "Asia/Tokyo" },
                    { key: "currency", value: "EUR" },
                ],
            }),
        ],
    ])("follows %s while the other tables stay the same", (_, edit) => {
        const before = base();
        prepareLedger(before, NOW);
        ledgerGlance(before, NOW);
        const after = edit(before);

        expect(figures(prepareLedger(after, NOW))).toStrictEqual(figures(prepareLedger(fromScratch(after), NOW)));
        expect(ledgerGlance(after, NOW)).toStrictEqual(ledgerGlance(fromScratch(after), NOW));
    });

    it("follows the clock while every table stays the same", () => {
        const shelf = base();
        prepareLedger(shelf, NOW);
        ledgerGlance(shelf, NOW);
        const later = at("2026-10-26T15:00:00Z");

        expect(figures(prepareLedger(shelf, later))).toStrictEqual(figures(prepareLedger(fromScratch(shelf), later)));
        expect(ledgerGlance(shelf, later)).toStrictEqual(ledgerGlance(fromScratch(shelf), later));
    });

    it("follows the opening while every table stays the same", () => {
        const shelf = base();
        prepareLedger(shelf, NOW);
        ledgerGlance(shelf, NOW);

        expect(figures(prepareLedger(shelf, NOW, opening))).toStrictEqual(
            figures(prepareLedger(fromScratch(shelf), NOW, opening))
        );
        expect(ledgerGlance(shelf, NOW, opening)).toStrictEqual(ledgerGlance(fromScratch(shelf), NOW, opening));
    });

    it("keeps the valued entries and the balances when only a budget changes", () => {
        const shelf = base();
        const before = prepareLedger(shelf, NOW);
        const glance = ledgerGlance(shelf, NOW);
        const budgeted = { ...shelf, budgets: [budget("rent", 2000)] };

        expect(prepareLedger(budgeted, NOW).rows).toBe(before.rows);
        expect(ledgerGlance(budgeted, NOW).balances).toBe(glance.balances);
    });
});
