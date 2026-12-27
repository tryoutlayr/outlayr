import type { PushRow } from "@outlayr/backend/confect/sync";
import type { Doc } from "@outlayr/backend/convex/_generated/dataModel";
import { BUDGET_TYPE } from "@outlayr/money/budget-window";
import { utcDateString } from "@outlayr/money/dates";
import { homeHistoryOf, ledgerCellsOf, openingCells } from "@outlayr/money/ledger-cells";
import { ledgerGlance } from "@outlayr/money/ledger-view";
import { DAY_MS } from "@outlayr/money/ledger-zone";
import { describe, expect, it } from "vite-plus/test";

import type { LedgerBooks, RateRow } from "@/lib/ledger-books";
import {
    accountRow,
    budgetRow,
    categoryRow,
    envelope,
    installmentPlanRow,
    installmentRow,
    ledgerBooks,
    outsideMoveRow,
    outsidePaymentRow,
    rateRow,
    transactionRow,
    transferRow,
} from "@/lib/test-ledger";

import { categoryBudgets, kpis } from "../../../lib/dashboard-series";
import { periodTotal, prepareLedger, rowsBetween, total } from "../../../lib/dashboard-series-ledger";
import { periodOf } from "../../../lib/dashboard-series-period";
import { lightSince } from "../../../lib/ledger-window";
import { reachesOpening, viewCovered } from "../../../lib/light-views";
import { accountEntries, accountRows, accountsCovered, earlierEntries, statementOf } from "../accounts/model";
import { budgetsOverview } from "../budgets/model";
import { periodKeysOf } from "../shell/period-keys";
import { listCovered, queryRows, tally } from "../transactions/model";
import { accountBalances, budgetRows, everyDay, homeCovered } from "./model";
import { spendingPace } from "./pace";

const NOW = Date.parse("2026-10-10T15:00:00Z");
const FIRST_DAY = Date.UTC(2024, 3, 1);
const CUTOFF = Date.UTC(2025, 8, 1);
const SCOPE = { accounts: [] };
const ACCOUNT_IDS = ["cash", "bank", "card"] as const;
const CURRENCIES = ["USD", "VES", "EUR"] as const;
const CATEGORY_IDS = ["food", "rent", "salary", null] as const;
const october = periodOf("2026-10", 1);

function seededRandom(seed: number) {
    let state = seed;
    return () => {
        state = (state * 1_664_525 + 1_013_904_223) % 2 ** 32;
        return state / 2 ** 32;
    };
}

const accountDoc = (localId: string, fields: Partial<Doc<"accounts">>) =>
    accountRow({
        ...envelope(localId),
        initialBalanceUsd: 0,
        name: localId,
        ...fields,
    });
const budgetDoc = (localId: string, fields: Partial<Doc<"budgets">>) =>
    budgetRow({
        ...envelope(localId),
        amountUsd: 0,
        startDate: 0,
        type: BUDGET_TYPE.month,
        ...fields,
    });
const categoryDoc = (localId: string, fields: Partial<Doc<"categories">>) =>
    categoryRow({
        ...envelope(localId),
        name: localId,
        ...fields,
    });
const rateDoc = (localId: string, fields: Partial<RateRow>) =>
    rateRow({
        _id: localId,
        date: "2026-01-01",
        quote: "USD",
        rate: 1,
        ...fields,
    });
const installmentPlanDoc = (localId: string, fields: Partial<Doc<"installmentPlans">>) =>
    installmentPlanRow({
        ...envelope(localId),
        accountId: "cash",
        transactionId: localId,
        ...fields,
    });
const installmentDoc = (localId: string, fields: Partial<Doc<"installments">>) =>
    installmentRow({
        ...envelope(localId),
        planId: "plan",
        ...fields,
    });
const outsideMoveDoc = (localId: string, fields: Partial<Doc<"outsideMoves">>) =>
    outsideMoveRow({
        ...envelope(localId),
        accountId: "cash",
        amountUsd: 0,
        ...fields,
    });
const outsidePaymentDoc = (localId: string, fields: Partial<Doc<"outsidePayments">>) =>
    outsidePaymentRow({
        ...envelope(localId),
        amountUsd: 0,
        planId: "plan",
        ...fields,
    });
const transactionDoc = (localId: string, fields: Partial<Doc<"transactions">>) =>
    transactionRow({
        ...envelope(localId),
        accountId: "cash",
        amountUsd: 0,
        date: FIRST_DAY,
        day: FIRST_DAY,
        ...fields,
    });
const transferDoc = (localId: string, fields: Partial<Doc<"transfers">>) =>
    transferRow({
        ...envelope(localId),
        fromAccountId: "cash",
        fromAmountUsd: 0,
        toAccountId: "cash",
        toAmountUsd: 0,
        ...fields,
    });

function books(budget: Partial<Doc<"budgets">> = {}): LedgerBooks {
    const random = seededRandom(11);
    const pick = <T>(values: readonly T[]) => values[Math.floor(random() * values.length)] as T;
    const stamp = () => {
        const date = FIRST_DAY + Math.floor(random() * (NOW - FIRST_DAY));
        return {
            amount: Math.round(random() * 100_000) / 100,
            amountUsd: random() < 0.15 ? null : Math.round(random() * 10_000) / 100,
            date,
            day: date,
            deletedAt: random() < 0.1 ? date : null,
        };
    };
    const account = (localId: string, currency: string, kind?: string) =>
        accountDoc(localId, { currency, initialBalance: 250, initialBalanceDate: FIRST_DAY, kind, name: localId });
    return ledgerBooks({
        accounts: [account("cash", "USD"), account("bank", "VES"), account("card", "EUR", "credit")],
        appMeta: [
            { key: "timeZone", value: "America/Caracas" },
            { key: "currency", value: "VES" },
        ],
        budgets: [
            budgetDoc("budget-food", {
                amount: 400,
                amountUsd: 400,
                categoryId: "food",
                currency: "USD",
                dateCreated: FIRST_DAY,
                rollover: false,
                startDate: FIRST_DAY,
                type: BUDGET_TYPE.month,
                ...budget,
            }),
        ],
        categories: ["food", "rent", "salary"].map((localId) =>
            categoryDoc(localId, {
                color: "#000000",
                income: localId === "salary",
                name: localId,
                parentId: null,
            })
        ),
        exchangeRates: Array.from({ length: Math.ceil((NOW - FIRST_DAY) / DAY_MS) - 40 }, (_, index) => {
            const date = utcDateString(FIRST_DAY + (index + 40) * DAY_MS);
            return [
                rateDoc(`ves-${date}`, { date, quote: "VES", rate: 40 + index * 0.37 }),
                rateDoc(`eur-${date}`, { date, quote: "EUR", rate: 0.9 + index * 0.0001 }),
            ];
        }).flat(),
        installmentPlans: [installmentPlanDoc("plan", { accountId: "card" })],
        outsideMoves: Array.from({ length: 80 }, (_, index) =>
            outsideMoveDoc(`move-${index}`, { ...stamp(), accountId: pick(ACCOUNT_IDS) })
        ),
        outsidePayments: Array.from({ length: 80 }, (_, index) =>
            outsidePaymentDoc(`payment-${index}`, { ...stamp(), planId: "plan" })
        ),
        transactions: Array.from({ length: 4000 }, (_, index) => {
            const categoryId = pick(CATEGORY_IDS);
            return transactionDoc(`entry-${index}`, {
                ...stamp(),
                accountId: pick([...ACCOUNT_IDS, null]),
                categoryId,
                currency: pick(CURRENCIES),
                exchangeRate: null,
                exchangeRateType: null,
                income: categoryId === "salary",
                note: "",
                recurringCoefficient: 1,
                recurringEndDate: null,
                recurringType: index % 9 === 0 ? 1 : 0,
            });
        }),
        transfers: Array.from({ length: 200 }, (_, index) => {
            const row = stamp();
            return transferDoc(`transfer-${index}`, {
                date: row.date,
                day: row.day,
                deletedAt: row.deletedAt,
                fromAccountId: pick(ACCOUNT_IDS),
                fromAmount: row.amount,
                fromAmountUsd: row.amountUsd,
                fromCurrency: pick(CURRENCIES),
                note: "",
                toAccountId: pick(ACCOUNT_IDS),
                toAmount: Math.round(random() * 100_000) / 100,
                toAmountUsd: row.amountUsd,
                toCurrency: pick(CURRENCIES),
            });
        }),
    });
}

function opened(all: LedgerBooks, cutoff = CUTOFF) {
    const before = <Row extends { date: number; deletedAt: number | null }>(rows: readonly Row[]) =>
        rows.filter((row) => row.deletedAt === null && row.date < cutoff);
    const since = <Row extends { date: number }>(rows: readonly Row[]) => rows.filter((row) => row.date >= cutoff);
    const opening = {
        cells: openingCells(
            ledgerCellsOf({
                outsideMoves: before(all.outsideMoves),
                outsidePayments: before(all.outsidePayments),
                transactions: before(all.transactions),
                transfers: before(all.transfers),
            }),
            all.accounts,
            all.installmentPlans
        ),
        cutoff,
    };
    const recent: LedgerBooks = {
        ...all,
        outsideMoves: since(all.outsideMoves),
        outsidePayments: since(all.outsidePayments),
        transactions: all.transactions.filter(
            (row) => row.deletedAt === null && (row.date >= cutoff || row.recurringType > 0)
        ),
        transfers: since(all.transfers),
    };
    return { opening, recent };
}

const home = (ledger: ReturnType<typeof prepareLedger>, glance: ReturnType<typeof ledgerGlance>) => ({
    balances: accountBalances(ledger, october, false, []),
    budgets: budgetRows(ledger, categoryBudgets(ledger, october)),
    days: everyDay(ledger, october, SCOPE, []),
    pace: spendingPace(ledger, october, SCOPE, []),
    figures: kpis(ledger, october, SCOPE),
    net: glance.balances.net,
    owed: glance.balances.owed,
    rows: glance.balances.accounts.map((account) => account.balanceInMainCurrency),
    upcoming: glance.upcoming,
});

describe("Home on the rows since thirteen months back", () => {
    it("shows the figures the whole ledger gives", () => {
        const all = books();
        const { opening, recent } = opened(all);
        const light = prepareLedger(recent, NOW, opening);

        const whole = prepareLedger(all, NOW);
        const listed = periodKeysOf(light, october.key).map((key) => periodOf(key, 1));
        const spent = (ledger: typeof light) =>
            listed.map(({ from, to }) => total(ledger, rowsBetween(ledger, SCOPE, from, to, false)));

        expect(homeCovered(light, october)).toBe(true);
        expect(home(light, ledgerGlance(recent, NOW, opening))).toStrictEqual(home(whole, ledgerGlance(all, NOW)));
        expect(listed.length).toBeGreaterThan(12);
        expect(spent(light)).toStrictEqual(spent(whole));
    });

    it("keeps monthly totals, picker, balances and charts through the last page of history", () => {
        const source = books();
        const all: LedgerBooks = {
            ...source,
            accounts: source.accounts.map((row) => ({ ...row, currency: "USD" })),
            appMeta: [{ key: "timeZone", value: "America/Caracas" }],
            outsideMoves: [],
            outsidePayments: [],
            transfers: [],
            transactions: source.transactions.map((row) => ({
                ...row,
                currency: "USD",
                recurringType: 0,
                date: Math.floor(row.date / DAY_MS) * DAY_MS + 12 * 3_600_000,
            })),
        };
        const { opening, recent } = opened(all);
        const until = Date.UTC(2026, 7, 1);
        const earlier = recent.transactions
            .filter((row) => row.date < until)
            .map((row) => ({ ...row, accountId: row.accountId ?? null }));
        const history = homeHistoryOf(earlier, opening.cutoff, until);
        if (!history) {
            throw new Error("Expected a single-currency history");
        }
        const projected = { ...opening, history, cutoff: until };
        const short = { ...recent, transactions: recent.transactions.filter((row) => row.date >= until) };
        const complete = prepareLedger(all, NOW);
        const expected = home(complete, ledgerGlance(all, NOW));
        const keys = periodKeysOf(prepareLedger(recent, NOW, opening), october.key);
        for (const seed of [short, recent]) {
            const light = prepareLedger(seed, NOW, projected);
            expect(viewCovered(light, october, "/", {})).toBe(true);
            expect(viewCovered(light, october, "/", { q: "food" })).toBe(false);
            expect(viewCovered(light, october, "/budgets", {})).toBe(false);
            expect(home(light, ledgerGlance(seed, NOW, projected))).toStrictEqual(expected);
            expect(periodKeysOf(light, october.key)).toStrictEqual(keys);
            for (const key of keys) {
                const month = periodOf(key, 1);
                expect(periodTotal(light, SCOPE, month, false)).toBe(
                    total(complete, rowsBetween(complete, SCOPE, month.from, month.to, false))
                );
            }
        }
        const byMonth = (rows: LedgerBooks, dueDate: number) => ({
            ...rows,
            appMeta: [...rows.appMeta, { key: "installmentsByMonth", value: "true" }],
            installmentPlans: [installmentPlanDoc("plan", { transactionId: "older" })],
            installments: [installmentDoc("due", { amount: 1, dueDate, sequence: 1 })],
        });
        // The summed months cannot say whether they hold the purchase, and the ordinary page has their rows.
        const paidOff = opening.cutoff - DAY_MS;
        expect(viewCovered(prepareLedger(byMonth(short, paidOff), NOW, projected), october, "/", {})).toBe(false);
        expect(viewCovered(prepareLedger(byMonth(recent, paidOff), NOW, opening), october, "/", {})).toBe(true);
        const shifted = { ...short, appMeta: [...short.appMeta, { key: "firstDayOfMonth", value: "15" }] };
        expect(homeCovered(prepareLedger(shifted, NOW, projected), periodOf("2026-09", 15))).toBe(false);
        expect(
            homeHistoryOf(
                earlier.map((row) => ({ ...row, amount: 0.005 })),
                opening.cutoff,
                until
            )
        ).toBeNull();
    });

    describe("counting installments by month", () => {
        const byMonth = { key: "installmentsByMonth", value: "true" };
        const financed = (boughtAt: number, count = 24): LedgerBooks => {
            const all = books();
            return {
                ...all,
                appMeta: [...all.appMeta, byMonth],
                installmentPlans: [...all.installmentPlans, installmentPlanDoc("tv-plan", { transactionId: "tv" })],
                installments: Array.from({ length: count }, (_, index) =>
                    installmentDoc(`tv-${index}`, {
                        amount: 100,
                        dueDate: boughtAt + (index + 1) * 30 * DAY_MS,
                        planId: "tv-plan",
                        sequence: index + 1,
                    })
                ),
                transactions: [
                    ...all.transactions,
                    transactionDoc("tv", {
                        amount: 100 * count,
                        amountUsd: 100 * count,
                        categoryId: "food",
                        currency: "USD",
                        date: boughtAt,
                        day: boughtAt,
                    }),
                ],
            };
        };
        const covered = (all: LedgerBooks, path: "/" | "/budgets" | "/transactions") => {
            const { opening, recent } = opened(all, lightSince(path, NOW));
            return viewCovered(prepareLedger(recent, NOW, opening), october, path, {});
        };

        it("waits for the whole ledger on Home and Budgets while a purchase before the cutoff has installments after it", () => {
            const old = financed(Date.UTC(2025, 6, 10));
            const off = { ...old, appMeta: old.appMeta.filter((row) => row !== byMonth) };
            const paidOff = financed(Date.UTC(2025, 4, 10), 3);

            for (const path of ["/", "/budgets"] as const) {
                expect(covered(old, path)).toBe(false);
                expect(covered(off, path)).toBe(true);
                expect(covered(paidOff, path)).toBe(true);
            }
            expect(covered(old, "/transactions")).toBe(true);
        });

        it("shows the whole ledger's figures when the purchase is in the rows", () => {
            const all = financed(Date.UTC(2025, 10, 10));
            const { opening, recent } = opened(all);

            expect(covered(all, "/")).toBe(true);
            expect(home(prepareLedger(recent, NOW, opening), ledgerGlance(recent, NOW, opening))).toStrictEqual(
                home(prepareLedger(all, NOW), ledgerGlance(all, NOW))
            );
        });
    });

    it("keeps budget spending and history intact and waits for rollover or drilldown", () => {
        const all = books();
        const { opening, recent } = opened(all, lightSince("/budgets", NOW));
        const ledger = prepareLedger(recent, NOW, opening);
        expect(viewCovered(ledger, october, "/budgets", {})).toBe(true);
        expect(budgetsOverview(ledger, october)).toStrictEqual(budgetsOverview(prepareLedger(all, NOW), october));
        expect(viewCovered(ledger, october, "/budgets", { tab: "over" })).toBe(true);
        expect(viewCovered(ledger, october, "/budgets", { q: "food" })).toBe(false);
        const carrying = opened(books({ rollover: true }));
        expect(viewCovered(prepareLedger(carrying.recent, NOW, carrying.opening), october, "/budgets", {})).toBe(false);
    });

    it("waits for the whole ledger when a figure reaches further back", () => {
        const { opening, recent } = opened(books());
        const carrying = opened(books({ rollover: true }));

        expect(homeCovered(prepareLedger(recent, NOW, opening), periodOf("2025-09", 1))).toBe(false);
        expect(homeCovered(prepareLedger(recent, NOW, opening), periodOf("2026-10/year", 1))).toBe(false);
        expect(homeCovered(prepareLedger(carrying.recent, NOW, carrying.opening), october)).toBe(false);
    });

    it("lists a month of entries as the whole ledger does, from the rows since the month before", () => {
        const all = books();
        const { opening, recent } = opened(all, Date.UTC(2026, 8, 1));
        const light = prepareLedger(recent, NOW, opening);
        const whole = prepareLedger(all, NOW);
        const listed = (ledger: typeof light) => {
            const rows = queryRows(
                ledger,
                {
                    accounts: [],
                    categories: [],
                    max: null,
                    min: null,
                    q: "",
                    range: october,
                    sort: "newest",
                    type: undefined,
                },
                () => ""
            );
            return { rows, totals: tally(ledger, rows) };
        };

        expect(listCovered(light, october)).toBe(true);
        expect(listCovered(light, periodOf("2026-08", 1))).toBe(false);
        expect(listCovered(light, null)).toBe(false);
        expect(listed(light).rows.length).toBeGreaterThan(20);
        expect(listed(light)).toStrictEqual(listed(whole));
    });

    it("stops trusting the opening once a save reaches the rows it stands for", () => {
        const { opening, recent } = opened(books());
        const saved = (localId: string, date: number): PushRow[] => [
            {
                deletedAt: null,
                fields: {
                    accountId: "cash",
                    amount: 0,
                    amountUsd: 0,
                    categoryId: null,
                    currency: "USD",
                    customColor: null,
                    date,
                    day: date,
                    details: null,
                    emoji: null,
                    exchangeRate: null,
                    exchangeRateType: null,
                    icon: null,
                    imageColor: null,
                    imageKey: null,
                    income: false,
                    month: 0,
                    note: "",
                    onceRecurring: false,
                    recurringCoefficient: 1,
                    recurringEndDate: null,
                    recurringType: 0,
                },
                localId,
                restoredAt: null,
                table: "transactions",
                updatedAt: 0,
            },
        ];
        const old = recent.transactions.find((row) => row.date < CUTOFF);
        const light = { books: recent, opening };

        expect(old).toBeDefined();
        expect(reachesOpening(light, saved("new", NOW))).toBe(false);
        expect(reachesOpening(light, saved("new", CUTOFF - DAY_MS))).toBe(true);
        expect(reachesOpening(light, saved(old?.localId ?? "", NOW))).toBe(true);
        expect(reachesOpening({ books: recent, opening: null }, saved("new", CUTOFF - DAY_MS))).toBe(false);
    });
});

describe("Accounts on the rows since twelve months back", () => {
    const PURCHASE = Date.parse("2026-04-15T16:00:00Z");
    const MONTH_MS = 30 * DAY_MS;

    function carded(): LedgerBooks {
        const all = books();
        return {
            ...all,
            accounts: all.accounts.map((row) =>
                row.localId === "card" ? { ...row, creditLimit: 5000, paymentDay: 5, statementDay: 20 } : row
            ),
            installmentAllocations: [],
            installmentPlans: [installmentPlanDoc("plan", { accountId: "card", transactionId: "purchase" })],
            installments: Array.from({ length: 6 }, (_, index) =>
                installmentDoc(`installment-${index}`, {
                    amount: 100,
                    dueDate: PURCHASE + (index + 1) * MONTH_MS,
                    planId: "plan",
                    sequence: index + 1,
                })
            ),
            outsidePayments: all.outsidePayments
                .filter((row) => row.date > PURCHASE)
                .slice(0, 3)
                .map((row) => ({ ...row, amount: 50 })),
            transactions: [
                ...all.transactions,
                transactionDoc("purchase", {
                    accountId: "card",
                    amount: 600,
                    amountUsd: 650,
                    categoryId: "food",
                    currency: "EUR",
                    date: PURCHASE,
                    day: PURCHASE,
                    exchangeRate: null,
                    exchangeRateType: null,
                    income: false,
                    note: "Laptop",
                    recurringCoefficient: 1,
                    recurringEndDate: null,
                    recurringType: 0,
                }),
            ],
        };
    }

    const accounts = (rows: LedgerBooks, opening: Parameters<typeof prepareLedger>[2] = null) => {
        const ledger = prepareLedger(rows, NOW, opening);
        const listed = accountRows(ledger, ledgerGlance(rows, NOW, opening));
        const card = listed.find((row) => row.id === "card");
        return { balances: listed.map((row) => row.value), statement: card ? statementOf(ledger, card) : null };
    };

    it("shows the balances and card statement the whole ledger gives", () => {
        const all = carded();
        const { opening, recent } = opened(all, lightSince("/accounts", NOW));
        const light = accounts(recent, opening);

        expect(accountsCovered(prepareLedger(recent, NOW, opening))).toBe(true);
        expect(light.statement?.due).toBeGreaterThan(0);
        expect(light).toStrictEqual(accounts(all));
    });

    it("waits for the whole ledger when a plan was bought before the cutoff", () => {
        const { opening, recent } = opened(books(), lightSince("/accounts", NOW));

        expect(accountsCovered(prepareLedger(recent, NOW, opening))).toBe(false);
    });

    it("trusts an opening that had no earlier transfers once it says so", () => {
        const cutoff = lightSince("/accounts", NOW);
        const { opening, recent } = opened({ ...carded(), transfers: [] }, cutoff);
        const flagged = { ...opening, noEarlierTransfers: true };

        expect(accountsCovered(prepareLedger(recent, NOW, opening))).toBe(false);
        const projected = prepareLedger(recent, NOW, flagged);
        expect(accountsCovered(projected)).toBe(true);
        const whole = prepareLedger({ ...carded(), transfers: [] }, NOW);
        const entries = (ledger: typeof whole) => accountEntries(ledger, "cash", "2024-03-01", ledger.today);
        expect(entries(projected).length + earlierEntries(projected, "cash")).toBe(entries(whole).length);
        expect(entries(projected).slice(0, 5)).toStrictEqual(entries(whole).slice(0, 5));
    });

    it("still waits when an open plan was bought before the cutoff, even with no earlier transfers", () => {
        const cutoff = lightSince("/accounts", NOW);
        const all = carded();
        const { opening, recent } = opened(
            {
                ...all,
                transactions: all.transactions.map((row) =>
                    row.localId === "purchase" ? { ...row, date: cutoff - DAY_MS, day: cutoff - DAY_MS } : row
                ),
                transfers: [],
            },
            cutoff
        );

        expect(accountsCovered(prepareLedger(recent, NOW, { ...opening, noEarlierTransfers: true }))).toBe(false);
    });
});
