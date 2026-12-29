import * as Schema from "effect/Schema";

import { accentOf } from "./accent";
import type { AccentColors } from "./accent";
import { accountBalance, balanceCellValue, cellIsExact } from "./account-balance";
import { accountsOverview } from "./account-overview";
import { leavesMoneyOut, spentForCategory, spentForMain } from "./budget-spent";
import type { ExpenseContribution } from "./budget-spent";
import { budgetStanding } from "./budget-standing";
import type { StoredBudget } from "./budget-standing";
import { billedLater, cardStatement, statementCycle, statementOpenedOn } from "./card-statement";
import { decimalsFor } from "./currency";
import { toCells } from "./currency-totals";
import type { CurrencyCell, CurrencyEntry } from "./currency-totals";
import { utcDateString } from "./dates";
import { merchantNote } from "./entry-row";
import { parseFavourites } from "./favourite-currencies";
import { planStandings, schedulesOf } from "./installment-books";
import type { PlanBooks, ScheduleBooks } from "./installment-books";
import { countedContributions, countedLedger, readStart } from "./installments-by-month";
import type { SchedulesByPurchase } from "./installments-by-month";
import { homeBalances } from "./ledger-cells";
import type { HomeHistory, OpeningCell } from "./ledger-cells";
import { accountLook, buildLog, entryLook, groupBy, placed } from "./ledger-log";
import type { AccountSource, CategorySource, EntrySource, TransferSource } from "./ledger-log";
import {
    DAY_MS,
    fallbackZone,
    dayStart,
    isoDay,
    monthWindow,
    utcDayStart,
    utcOffsetOf,
    wall,
    wallDay,
    ledgerZoneName,
    zoneOffsets,
} from "./ledger-zone";
import type { OffsetAt } from "./ledger-zone";
import { lastBy } from "./memo";
import { P2P_RATE_TYPES } from "./rates";
import { RECURRING_TYPE, stepWall } from "./recurrence";
import { roundMoney } from "./round";
import { partsByEntry } from "./split";
import type { StoredPart } from "./split";
import { monthlySubscriptionCost } from "./subscription-cost";
import { borrowRates, buildRateTable, valueDatedRowsIn } from "./valuation";
import type { RateTable } from "./valuation";

interface Transaction extends EntrySource {
    month?: number;
    deletedAt: number | null;
    recurringAnchorDay?: number | null;
    recurringCoefficient: number;
    recurringEndDate: number | null;
    seq: number;
}

interface Transfer extends TransferSource {
    deletedAt: number | null;
    fromAmountUsd: number | null;
    seq: number;
    toAmountUsd: number | null;
}

interface Account extends AccountSource {
    archivedAt?: number | null;
    currency: string;
    deletedAt: number | null;
    initialBalance: number;
    sortOrder: number;
}

interface Category extends CategorySource {
    deletedAt: number | null;
    localId: string;
    parentId: string | null;
}

interface Budget extends MainBudget {
    categoryId: string | null;
}

interface MainBudget extends StoredBudget {
    deletedAt: number | null;
    localId: string;
    seq: number;
    name: string | null;
}

interface InstallmentPlan {
    accountId: string;
    deletedAt: number | null;
    localId: string;
}

interface OutsidePayment {
    amount: number;
    amountUsd: number | null;
    date: number;
    deletedAt: number | null;
    planId: string;
    seq: number;
}

interface OutsideMove {
    accountId: string;
    amount: number;
    amountUsd: number | null;
    date: number;
    deletedAt: number | null;
    seq: number;
}

interface Setting {
    key: string;
    value: string | null;
}

type Rates = readonly {
    date: string;
    quote: string;
    rate: number;
    rateType?: string | null;
}[];

const P2P_TYPES: ReadonlySet<string> = new Set(Object.values(P2P_RATE_TYPES));

export const EntryKind = Schema.Literals(["expense", "income"]);

const entryKind = (income: boolean): typeof EntryKind.Type => (income ? "income" : "expense");

const MAX_ENTRIES = 50;

// SSR and the synced ledger can deliver tied accounts in different orders.
export const byAccountOrder = (a: Account, b: Account) =>
    a.sortOrder - b.sortOrder || a.localId.localeCompare(b.localId, "en");

// Valuation rounds per cell in input order, so rows read by date go back into the seq order a full scan gave.
export const bySeq = (a: { seq: number }, b: { seq: number }) => a.seq - b.seq;

type LegEntry = CurrencyEntry & { date: Date; leg: "flow" | "inbound" | "outbound" };

function groupCells(entries: readonly LegEntry[], key: (entry: LegEntry) => string): CurrencyCell[] {
    return [...groupBy(entries, key).values()].flatMap((group) => toCells(group));
}

const customName = (name: string | null) => (name?.trim() ? name.trim() : null);

export interface LedgerOpening {
    history?: HomeHistory;
    noEarlierTransfers?: boolean;
    cells: readonly OpeningCell[];
    cutoff: number;
}

export interface LedgerClock {
    now: number;
    offsetAt: OffsetAt;
}

export const LEDGER_SETTING_KEYS = [
    "accentColor",
    "animatedCharts",
    "currency",
    "firstDayOfMonth",
    "firstWeekday",
    "homeTimeZone",
    "incomeTracking",
    "installmentsByMonth",
    "showCents",
    "timeZone",
    "use24HourClock",
] as const;

export interface LedgerSettings {
    accent: AccentColors;
    animatedCharts: boolean;
    currency: string;
    firstDayOfMonth: number;
    firstWeekday: number;
    incomeTracking: boolean;
    /** Budgets and insights count each installment in the month it is due. */
    installmentsByMonth: boolean;
    showCents: boolean;
    /** The zone days count in, resolved by `ledgerZoneName`; null leaves the newest entry's offset. */
    timeZone: string | null;
    use24HourClock: boolean;
}

export function settingsOf(rows: readonly Setting[]): LedgerSettings {
    const value = (key: (typeof LEDGER_SETTING_KEYS)[number]) => rows.find((row) => row.key === key)?.value ?? null;
    const flag = (key: (typeof LEDGER_SETTING_KEYS)[number], fallback: boolean) => {
        const raw = value(key);
        return raw === null ? fallback : raw === "true";
    };
    return {
        accent: accentOf(value("accentColor")),
        animatedCharts: flag("animatedCharts", true),
        currency: value("currency") ?? "USD",
        firstDayOfMonth: Number(value("firstDayOfMonth")) || 1,
        firstWeekday: Number.parseInt(value("firstWeekday") ?? "", 10) || 1,
        incomeTracking: flag("incomeTracking", true),
        installmentsByMonth: flag("installmentsByMonth", false),
        showCents: flag("showCents", true),
        timeZone: ledgerZoneName(value("homeTimeZone"), value("timeZone")),
        use24HourClock: flag("use24HourClock", false),
    };
}

export const storedZoneOf = (timeZone: string | null) => (timeZone === null ? null : zoneOffsets(timeZone));

const live = <Row extends { deletedAt: number | null }>(rows: readonly Row[]) =>
    rows.filter((row) => row.deletedAt === null);

const happened = <Row extends { date: number; deletedAt: number | null }>(rows: readonly Row[], now: number) =>
    rows.filter((row) => row.deletedAt === null && row.date <= now);

const latestEntryZone = lastBy((transactions: readonly Transaction[], now: number): OffsetAt => {
    let latest: Transaction | undefined;
    for (const row of happened(transactions, now)) {
        if (latest === undefined || row.date > latest.date) {
            latest = row;
        }
    }
    return fallbackZone(latest?.day);
});

export function zoneOf(timeZone: string | null, transactions: readonly Transaction[], now: number): OffsetAt {
    return storedZoneOf(timeZone) ?? latestEntryZone(transactions, now);
}

// The P2P rows price the pegged coins in their quote, alongside the official ledger currency rates; any other type
// (eur_reference) is a reference, not a rate the ledger values with.
export const rateTableOf = lastBy((rows: Rates): RateTable => {
    const official: { date: string; quote: string; rate: number }[] = [];
    const p2p: { date: string; quote: string; rate: number; rateType: string }[] = [];
    for (const row of rows) {
        const rateType = row.rateType ?? "official";
        if (rateType === "official") {
            official.push(row);
        } else if (P2P_TYPES.has(rateType)) {
            p2p.push({ date: row.date, quote: row.quote, rate: row.rate, rateType });
        }
    }
    return buildRateTable(official, p2p);
});

/** The currencies whose rates a ledger loads whatever its budgets and plans are written in. */
export function heldCurrencies(books: {
    accounts: readonly Pick<Account, "currency" | "deletedAt">[];
    appMeta: readonly Setting[];
}): readonly string[] {
    const favourites = books.appMeta.find((row) => row.key === "favouriteCurrencies")?.value ?? null;
    return [
        ...new Set([
            settingsOf(books.appMeta).currency,
            ...parseFavourites(favourites),
            ...live(books.accounts).map((row) => row.currency),
        ]),
    ];
}

/** The table to price budget limits with. */
export function limitRatesOf(
    books: Pick<LedgerRows, "accounts" | "appMeta" | "budgets" | "exchangeRates" | "mainBudget">
): RateTable {
    const held = new Set(heldCurrencies(books));
    const written = [...books.budgets, ...books.mainBudget].flatMap((row) => row.currency ?? []);
    return borrowRates(
        rateTableOf(books.exchangeRates),
        written.filter((code) => !held.has(code))
    );
}

export function recentTransactions(
    {
        accounts,
        categories,
        transactions,
    }: { accounts: readonly Account[]; categories: readonly Category[]; transactions: readonly Transaction[] },
    { limit = 20, now, timeZone }: { limit?: number | undefined; now: number; timeZone: string | null }
) {
    const zone = storedZoneOf(timeZone);
    const categoryById = new Map(categories.map((row) => [row.localId, row]));
    const accountNames = new Map(accounts.map((row) => [row.localId, row.name]));
    return happened(transactions, now)
        .sort((a, b) => b.date - a.date)
        .slice(0, Math.min(Math.max(limit, 1), MAX_ENTRIES))
        .map((row) => {
            const category = row.categoryId ? categoryById.get(row.categoryId) : undefined;
            const offsetMs = utcOffsetOf(row.day, zone?.(row.day), row.month);
            return {
                account: row.accountId ? (accountNames.get(row.accountId) ?? null) : null,
                amount: row.amount,
                category: category?.name ?? null,
                currency: row.currency,
                date: isoDay(row.day, offsetMs),
                emoji: row.emoji ?? category?.emoji ?? null,
                id: row.localId,
                imageKey: row.imageKey,
                kind: entryKind(row.income),
                note: merchantNote(row, category?.name),
                timestamp: new Date(row.date).toISOString(),
                time: new Date(row.date + (zone?.(row.date) ?? offsetMs)).toISOString().slice(11, 16),
            };
        });
}

export function spendingSummary(
    {
        categories,
        schedules,
        transactionSplits,
        transactions,
        within,
    }: {
        categories: readonly Category[];
        schedules: SchedulesByPurchase;
        transactionSplits: readonly StoredPart[];
        /** From `readStart` of the window on, so an older purchase is there for the installments due in it. */
        transactions: readonly Transaction[];
        /** Only what these categories count. */
        within?: (categoryId: string | null) => boolean;
    },
    settings: Pick<LedgerSettings, "currency" | "firstDayOfMonth" | "timeZone">,
    rates: RateTable,
    { now, offsetAt }: LedgerClock,
    monthsAgo = 0
) {
    const { currency } = settings;
    const window = monthWindow(now, offsetAt, settings.firstDayOfMonth, Math.max(0, Math.trunc(monthsAgo)));
    // Whole UTC days around the window: a valuation cell is one UTC day, and a cell cut at the edge values
    // differently.
    const from = readStart(new Date(utcDayStart(window.start)), schedules).getTime();
    const to = utcDayStart(window.end - 1) + DAY_MS;
    const { byCategory: categoryRows, entries } = countedLedger(
        happened(transactions, now)
            .filter((row) => row.date >= from && row.date < to)
            .sort(bySeq)
            .map((row) => ({ ...row, date: new Date(row.date), id: row.localId })),
        { now: new Date(Math.min(now, window.end - 1)), since: new Date(window.start) },
        { parts: partsByEntry(transactionSplits), schedules, within },
        currency,
        rates
    );
    const categoryById = new Map(live(categories).map((row) => [row.localId, row]));
    const decimals = decimalsFor(currency);
    let exact = true;
    let spent = 0;
    let income = 0;
    const byCategory = new Map<string, number>();
    const byDay = new Map<string, number>();
    for (const { amount, date, income: earned, unvalued } of entries) {
        if (unvalued) {
            exact = false;
        } else if (earned) {
            income += amount;
        } else {
            spent += amount;
            const day = isoDay(date.getTime(), offsetAt(date.getTime()));
            byDay.set(day, (byDay.get(day) ?? 0) + amount);
        }
    }
    for (const { amount, categoryId, income: earned, unvalued } of categoryRows) {
        if (!earned && !unvalued) {
            const category = categoryId ? categoryById.get(categoryId) : undefined;
            const top = category?.parentId ? categoryById.get(category.parentId) : category;
            const name = top?.name ?? "Uncategorized";
            byCategory.set(name, (byCategory.get(name) ?? 0) + amount);
        }
    }
    return {
        currency,
        /** False when an entry has no rate into `currency`, so the figures leave it out. */
        exact,
        from: window.from,
        income: roundMoney(income, decimals),
        spent: roundMoney(spent, decimals),
        spentByCategory: [...byCategory]
            .map(([category, amount]) => ({ amount: roundMoney(amount, decimals), category }))
            .sort((a, b) => b.amount - a.amount),
        spentByDay: [...byDay]
            .map(([date, amount]) => ({ amount: roundMoney(amount, decimals), date }))
            .sort((a, b) => a.date.localeCompare(b.date)),
        to: window.to,
        today: isoDay(now, offsetAt(now)),
    };
}

interface AccountMoves {
    installmentPlans: readonly InstallmentPlan[];
    outsideMoves: readonly OutsideMove[];
    outsidePayments: readonly OutsidePayment[];
    transactions: readonly Transaction[];
    transfers: readonly Transfer[];
}

/** Everything that moved each account from `since` through `now`, signed by `income`. */
function accountLegs(
    books: AccountMoves,
    accounts: readonly Pick<Account, "currency" | "localId">[],
    now: number,
    since = Number.NEGATIVE_INFINITY
) {
    const ledger = new Map<string, LegEntry[]>(accounts.map((account) => [account.localId, []]));
    for (const row of happened(books.transactions, now).sort(bySeq)) {
        if (row.date < since) {
            continue;
        }
        if (row.accountId) {
            ledger.get(row.accountId)?.push({ ...row, date: new Date(row.date), leg: "flow" });
        }
    }
    for (const row of happened(books.transfers, now).sort(bySeq)) {
        if (row.date < since) {
            continue;
        }
        const date = new Date(row.date);
        ledger.get(row.fromAccountId)?.push({
            amount: row.fromAmount,
            amountUsd: row.fromAmountUsd,
            currency: row.fromCurrency,
            date,
            income: false,
            leg: "outbound",
        });
        ledger.get(row.toAccountId)?.push({
            amount: row.toAmount,
            amountUsd: row.toAmountUsd,
            currency: row.toCurrency,
            date,
            income: true,
            leg: "inbound",
        });
    }
    // A payment made outside Outlayr arrives on its order's account from nowhere.
    const planAccount = new Map(live(books.installmentPlans).map((row) => [row.localId, row.accountId]));
    const currencyOf = new Map(accounts.map((account) => [account.localId, account.currency]));
    for (const row of [...books.outsidePayments].sort(bySeq)) {
        const accountId = planAccount.get(row.planId);
        const accountCurrency = accountId === undefined ? undefined : currencyOf.get(accountId);
        const counted = row.deletedAt === null && row.date <= now && row.date >= since;
        if (!counted || accountId === undefined || accountCurrency === undefined) {
            continue;
        }
        ledger.get(accountId)?.push({
            amount: row.amount,
            amountUsd: row.amountUsd,
            currency: accountCurrency,
            date: new Date(row.date),
            income: true,
            leg: "inbound",
        });
    }
    for (const row of [...books.outsideMoves].sort(bySeq)) {
        const accountCurrency = currencyOf.get(row.accountId);
        const counted = row.deletedAt === null && row.date <= now && row.date >= since;
        if (!counted || accountCurrency === undefined) {
            continue;
        }
        ledger.get(row.accountId)?.push({
            amount: row.amount,
            amountUsd: row.amountUsd,
            currency: accountCurrency,
            date: new Date(row.date),
            income: true,
            leg: "inbound",
        });
    }
    return ledger;
}

export function accountBalances(
    books: AccountMoves & { accounts: readonly Account[] },
    currency: string,
    rates: RateTable,
    { now, offsetAt }: LedgerClock,
    opening: LedgerOpening | null = null
) {
    const prior = opening?.history && homeBalances(opening.history, now);
    const accounts = live(books.accounts)
        .filter((account) => (account.archivedAt ?? null) === null)
        .sort(byAccountOrder)
        .map((account) =>
            prior ? { ...account, initialBalance: account.initialBalance + (prior.get(account.localId) ?? 0) } : account
        );
    const since = opening?.cutoff ?? Number.NEGATIVE_INFINITY;
    const carried = new Map<string, OpeningCell[]>();
    for (const cell of opening?.cells ?? []) {
        carried.set(cell.accountId, [...(carried.get(cell.accountId) ?? []), cell]);
    }
    const ledger = accountLegs(books, accounts, now, since);
    const overview = accountsOverview(
        accounts.map((row) => ({ ...row, id: row.localId })),
        accounts.flatMap((account) => [
            ...(carried.get(account.localId) ?? []),
            ...groupCells(ledger.get(account.localId) ?? [], (entry) => entry.leg).map((cell) => ({
                ...cell,
                accountId: account.localId,
            })),
        ]),
        currency,
        rates,
        new Date(now)
    );
    const decimals = decimalsFor(currency);
    if (overview === null) {
        return { accounts: [], currency, net: 0, owed: 0, owned: 0 };
    }
    return {
        accounts: accounts.flatMap((account, index) => {
            const row = overview.rows[index];
            if (row === undefined) {
                return [];
            }
            const own = accountBalance(
                account,
                [
                    ...(carried.get(account.localId) ?? []),
                    ...groupCells(
                        ledger.get(account.localId) ?? [],
                        (entry) => `${entry.leg}|${isoDay(entry.date.getTime(), offsetAt(entry.date.getTime()))}`
                    ),
                ],
                rates
            );
            return [
                {
                    balance: roundMoney(own.total, decimalsFor(account.currency)),
                    balanceInMainCurrency: roundMoney(row.balance, decimals),
                    currency: account.currency,
                    customColor: account.customColor,
                    emoji: account.emoji,
                    exact: own.exact && row.exact,
                    exactInOwnCurrency: own.exact,
                    icon: account.icon,
                    imageColor: account.imageColor,
                    imageKey: account.imageKey,
                    id: account.localId,
                    kind: row.kind,
                    name: account.name,
                },
            ];
        }),
        currency,
        net: roundMoney(overview.total, decimals),
        owed: roundMoney(overview.owe, decimals),
        owned: roundMoney(overview.own, decimals),
    };
}

// The card view and the web's balance check add up the same cells in the same order, so a half cent rounds the same
// way here.
const legsBalance = (
    account: Pick<Account, "currency" | "initialBalance">,
    legs: readonly LegEntry[],
    rates: RateTable
) =>
    accountBalance(
        account,
        groupCells(
            legs,
            (entry) => `${entry.leg}|${entry.currency}|${utcDateString(entry.date.getTime())}|${entry.income}`
        ),
        rates
    );

/**
 * What the ledger holds today for the moment each account was last checked, by account ID. It is derived, not stored,
 * so a row logged after the check with an earlier date moves it.
 */
export function balancesAtCheck(
    books: AccountMoves & {
        accounts: readonly (Pick<Account, "currency" | "initialBalance" | "localId"> & { checkedAt?: number | null })[];
    },
    rates: RateTable,
    now: number
) {
    const checked = books.accounts.flatMap(({ checkedAt, ...account }) =>
        checkedAt == null ? [] : [{ ...account, checkedAt }]
    );
    const ledger = checked.length === 0 ? null : accountLegs(books, checked, now);
    return new Map(
        checked.map((account) => {
            const legs = (ledger?.get(account.localId) ?? [])
                .filter((entry) => entry.date.getTime() <= account.checkedAt)
                .sort((a, b) => a.date.getTime() - b.date.getTime());
            return [
                account.localId,
                roundMoney(legsBalance(account, legs, rates).total, decimalsFor(account.currency)),
            ] as const;
        })
    );
}

type PlanRowOf<Key extends keyof PlanBooks> = PlanBooks[Key][number];

interface StatementBooks extends Pick<PlanBooks, "installmentAllocations" | "installments"> {
    installmentPlans: readonly (InstallmentPlan & PlanRowOf<"installmentPlans">)[];
    outsideMoves: readonly OutsideMove[];
    outsidePayments: readonly (OutsidePayment & PlanRowOf<"outsidePayments">)[];
    transactions: readonly (PlanRowOf<"transactions"> & Transaction)[];
    transfers: readonly (PlanRowOf<"transfers"> & Transfer)[];
}

interface StatementSummary {
    currency: string;
    dueDate: string;
    exact: boolean;
    periodEnd: string;
    periodStart: string;
    remainingDue: number | null;
    statementAmount: number | null;
}

/**
 * The last closed statement of one card. `statementAmount` is what it asked for at its close; `remainingDue` takes off
 * what came in since, as the card view does. Null amounts mean the card opened after the close.
 */
export function statementSummary(
    books: StatementBooks,
    account: Pick<Account, "currency" | "deletedAt" | "initialBalance" | "localId"> & { initialBalanceDate: number },
    days: { paymentDay: number; statementDay: number; statementDue: string | null },
    rates: RateTable,
    clock: LedgerClock
): StatementSummary {
    const { now, offsetAt } = clock;
    const dayOf = (instant: number) => isoDay(instant, offsetAt(instant));
    const today = dayOf(now);
    const cycle = statementCycle(days.statementDay, days.paymentDay, today, days.statementDue);
    const { currency } = account;
    const decimals = decimalsFor(currency);
    const legs = [...(accountLegs(books, [account], now).get(account.localId) ?? [])].sort(
        (a, b) => a.date.getTime() - b.date.getTime()
    );
    const billed = legs.filter((entry) => dayOf(entry.date.getTime()) <= cycle.closedOn);
    const after = legs.filter((entry) => dayOf(entry.date.getTime()) > cycle.closedOn);
    const atClose = legsBalance(account, billed, rates);
    const flows = after.flatMap((entry) =>
        toCells([entry]).map((cell) => ({
            day: dayOf(entry.date.getTime()),
            exact: !cell.income || cellIsExact(cell, currency, rates),
            value: roundMoney((cell.income ? 1 : -1) * balanceCellValue(cell, currency, rates), decimals),
        }))
    );
    const plansBy = (counted: (row: { date: number }) => boolean) =>
        planStandings(
            {
                ...books,
                accounts: [account],
                installmentPlans: books.installmentPlans.filter((row) => row.accountId === account.localId),
                outsidePayments: books.outsidePayments.filter(counted),
                transactions: books.transactions.filter(counted),
                transfers: books.transfers.filter(counted),
            },
            now
        ).map(({ purchase, standing }) => ({
            purchaseDay: purchase === null ? null : dayOf(purchase.date),
            rows: standing.rows.map((each) => ({
                day: dayOf(each.row.dueDate.getTime()),
                remaining: each.remaining,
            })),
        }));
    const start = roundMoney(atClose.total, decimals);
    // A zero opening balance has no real date, so a card with movements before it was already open then.
    const openedDay =
        account.initialBalance === 0 && billed.length > 0 ? cycle.closedOn : dayOf(account.initialBalanceDate);
    const statement = cardStatement(
        { ...days, currency, openedDay },
        { flows, start },
        today,
        plansBy((row) => row.date <= now)
    );
    if (statement !== null && statement.cycle.closedOn !== cycle.closedOn) {
        return statementSummary(books, account, { ...days, statementDue: null }, rates, clock);
    }
    const due = statement?.due ?? null;
    const plansAtClose = plansBy((row) => dayOf(row.date) <= cycle.closedOn);
    return {
        currency,
        dueDate: cycle.dueOn,
        exact: atClose.exact && flows.every((flow) => flow.exact),
        periodEnd: cycle.closedOn,
        periodStart: statementOpenedOn(days.statementDay, cycle.closedOn),
        remainingDue: due,
        statementAmount:
            due === null ? null : roundMoney(Math.max(0, -start - billedLater(plansAtClose, cycle)), decimals) || 0,
    };
}

export interface BudgetBooks {
    budgets: readonly Budget[];
    categories: readonly Category[];
    mainBudget: readonly MainBudget[];
    schedules: SchedulesByPurchase;
    transactionSplits: readonly StoredPart[];
    transactions: readonly Transaction[];
}

interface BudgetContext {
    categories: Map<string, Category>;
    clock: { currency: string; now: Date; offsetAt: OffsetAt; rates: RateTable };
    contributions: ExpenseContribution[];
}

const budgetContext = (
    books: BudgetBooks,
    currency: string,
    rates: RateTable,
    { now, offsetAt }: LedgerClock
): BudgetContext => {
    const categories = new Map(live(books.categories).map((row) => [row.localId, row]));
    const contributions = countedContributions(
        happened(books.transactions, now)
            .filter((row) => !row.income)
            .sort(bySeq)
            .map((row) => ({ ...row, date: new Date(row.date), id: row.localId })),
        { now: new Date(now) },
        { parts: partsByEntry(books.transactionSplits), schedules: books.schedules },
        (categoryId) => (categoryId ? (categories.get(categoryId)?.parentId ?? null) : null),
        currency,
        rates
    ).map((row) => ({ ...row, date: wall(row.date.getTime(), offsetAt(row.date.getTime())) }));
    return { categories, clock: { currency, now: wall(now, offsetAt(now)), offsetAt, rates }, contributions };
};

const categoryBudgetStanding = (row: Budget, { categories, clock, contributions }: BudgetContext) => {
    const { categoryId } = row;
    return {
        ...budgetStanding(
            row,
            row.rollover && categoryId !== null,
            (start, last) => (categoryId === null ? 0 : spentForCategory(contributions, categoryId, start, last)),
            (start, last) => categoryId !== null && leavesMoneyOut(contributions, categoryId, start, last),
            clock
        ),
        category: categoryId ? (categories.get(categoryId)?.name ?? null) : null,
        categoryId,
        configuredAmount: row.amount,
        configuredCurrency: row.currency,
        id: row.localId,
        version: row.seq,
        name: customName(row.name),
        subcategories: [...categories.values()].flatMap((child) =>
            categoryId !== null && child.parentId === categoryId && child.name ? [child.name] : []
        ),
    };
};

const overallStanding = (main: MainBudget, { clock, contributions }: BudgetContext) =>
    budgetStanding(
        main,
        main.rollover,
        (start, last) => spentForMain(contributions, start, last),
        (start, last) => leavesMoneyOut(contributions, null, start, last),
        clock
    );

const budgetsInOrder = (budgets: readonly Budget[]) =>
    live(budgets).sort((a, b) => (a.dateCreated ?? 0) - (b.dateCreated ?? 0));

export function budgetStatus(books: BudgetBooks, currency: string, rates: RateTable, ledgerClock: LedgerClock) {
    const context = budgetContext(books, currency, rates, ledgerClock);
    const main = books.mainBudget.find((row) => row.deletedAt === null);
    return {
        categories: budgetsInOrder(books.budgets).map((row) => categoryBudgetStanding(row, context)),
        currency,
        overall: main
            ? {
                  ...overallStanding(main, context),
                  configuredAmount: main.amount,
                  configuredCurrency: main.currency,
                  id: main.localId,
                  name: customName(main.name),
                  version: main.seq,
              }
            : null,
    };
}

export function budgetStandings(books: BudgetBooks, currency: string, rates: RateTable, ledgerClock: LedgerClock) {
    const context = budgetContext(books, currency, rates, ledgerClock);
    const main = books.mainBudget.find((row) => row.deletedAt === null);
    return [
        ...budgetsInOrder(books.budgets).map((row) => {
            const standing = categoryBudgetStanding(row, context);
            return {
                ...standing,
                id: row.localId,
                kind: "category" as const,
                name: standing.name ?? standing.category,
            };
        }),
        ...(main === undefined
            ? []
            : [
                  {
                      ...overallStanding(main, context),
                      id: "overall" as const,
                      kind: "overall" as const,
                      name: customName(main.name),
                  },
              ]),
    ];
}

// One step on the ledger's wall clock, as `landingDate` takes it: from the start of the day the row was dated.
// UTC getters only, so the runtime's zone (the server's, then the browser's) never moves the day.
function landsOnWall(row: Transaction, offsetAt: OffsetAt, today: number): Date {
    const dated = row.date + offsetAt(row.date);
    if (dated > today) {
        return new Date(dated);
    }
    const midnight = dated - (((dated % DAY_MS) + DAY_MS) % DAY_MS);
    const anchor = row.recurringAnchorDay ?? new Date(dated).getUTCDate();
    const next = stepWall(midnight, row.recurringType, row.recurringCoefficient ?? 1, anchor);
    return new Date(next ?? dated);
}

function scheduleOf(
    books: { categories: readonly Category[]; transactions: readonly Transaction[] },
    currency: string,
    rates: RateTable,
    { now, offsetAt }: LedgerClock
) {
    const categories = new Map(live(books.categories).map((row) => [row.localId, row]));
    const today = wall(now, offsetAt(now));
    const scheduled = live(books.transactions)
        .filter((row) => row.recurringType > RECURRING_TYPE.none || row.date > now)
        .sort(bySeq);
    // Ended schedules are dropped here on the ledger's days; the shared helper compares in the runtime's zone.
    const todayKey = wallDay(today);
    const perMonth = monthlySubscriptionCost(
        scheduled
            .filter(
                (row) =>
                    row.recurringEndDate === null ||
                    isoDay(row.recurringEndDate, offsetAt(row.recurringEndDate)) >= todayKey
            )
            .map((row) => ({ ...row, date: new Date(row.date), recurringEndDate: null })),
        currency,
        rates,
        today
    );
    return {
        categories,
        charges: scheduled
            .map((row) => ({
                landsOn: landsOnWall(row, offsetAt, today.getTime()),
                row,
            }))
            .sort((a, b) => a.landsOn.getTime() - b.landsOn.getTime()),
        currency,
        monthlyCost: perMonth
            .filter((bucket) => bucket.transactionCount > 0)
            .map((bucket) => ({
                amount: roundMoney(-bucket.amount, decimalsFor(bucket.currencyCode)),
                currency: bucket.currencyCode,
                schedules: bucket.transactionCount,
            })),
    };
}

const CADENCES = new Map<number, string>(Object.entries(RECURRING_TYPE).map(([name, code]) => [code, name]));

const cadenceOf = (recurringType: number) =>
    recurringType === RECURRING_TYPE.none ? null : (CADENCES.get(recurringType) ?? null);

export function upcomingCharges(
    books: { categories: readonly Category[]; transactions: readonly Transaction[] },
    currency: string,
    rates: RateTable,
    clock: LedgerClock
) {
    const { categories, charges, monthlyCost } = scheduleOf(books, currency, rates, clock);
    const { offsetAt } = clock;
    return {
        charges: charges.map(({ landsOn, row }) => {
            const category = row.categoryId ? (categories.get(row.categoryId)?.name ?? null) : null;
            return {
                amount: row.amount,
                category,
                currency: row.currency,
                endsOn:
                    row.recurringEndDate === null ? null : isoDay(row.recurringEndDate, offsetAt(row.recurringEndDate)),
                kind: entryKind(row.income),
                nextCharge: wallDay(landsOn),
                note: merchantNote(row, category),
                repeats:
                    row.recurringType === RECURRING_TYPE.none
                        ? null
                        : { cadence: cadenceOf(row.recurringType), every: row.recurringCoefficient },
                scheduleId: row.recurringType === RECURRING_TYPE.none ? null : row.localId,
            };
        }),
        currency,
        monthlyCost,
    };
}

function ledgerUpcoming(
    books: { categories: readonly Category[]; transactions: readonly Transaction[] },
    currency: string,
    rates: RateTable,
    clock: LedgerClock
) {
    const { categories, charges, monthlyCost } = scheduleOf(books, currency, rates, clock);
    const valuedIn = (row: EntrySource, landsOn: Date) => {
        if (row.currency === currency) {
            return { amount: row.amount, currency, valued: null };
        }
        // Valued at the coming charge: a renewal's saved date can predate every held rate.
        const [value] = valueDatedRowsIn([{ ...row, date: landsOn }], currency, rates);
        return placed(row, currency, value ?? null);
    };
    const ids = new Set(charges.map(({ row }) => row.localId));
    const feeOf = new Map(
        charges.flatMap(({ landsOn, row }) =>
            row.feeForId && ids.has(row.feeForId) ? [[row.feeForId, valuedIn(row, landsOn)] as const] : []
        )
    );
    return {
        charges: charges
            .filter(({ row }) => !(row.feeForId && ids.has(row.feeForId)))
            .map(({ landsOn, row }) => {
                const category = row.categoryId ? categories.get(row.categoryId) : undefined;
                return {
                    ...valuedIn(row, landsOn),
                    accountId: row.accountId,
                    cadence: cadenceOf(row.recurringType),
                    every: row.recurringCoefficient,
                    fee: feeOf.get(row.localId) ?? null,
                    id: row.localId,
                    kind: entryKind(row.income),
                    look: entryLook(row, category),
                    nextCharge: wallDay(landsOn),
                    note: row.note || category?.name || "",
                };
            }),
        currency,
        monthlyCost,
    };
}

export function nextChangeAt(
    books: {
        outsideMoves: readonly OutsideMove[];
        outsidePayments: readonly OutsidePayment[];
        transactions: readonly Transaction[];
        transfers: readonly Transfer[];
    },
    { now, offsetAt }: LedgerClock
) {
    const tomorrow = Date.parse(`${isoDay(now, offsetAt(now))}T00:00:00Z`) + DAY_MS;
    let next = dayStart(tomorrow, offsetAt);
    for (const row of [...books.transactions, ...books.transfers, ...books.outsidePayments, ...books.outsideMoves]) {
        if (row.deletedAt === null && row.date > now && row.date < next) {
            next = row.date;
        }
    }
    return next;
}

export interface LedgerRows {
    accounts: readonly Account[];
    appMeta: readonly Setting[];
    budgets: readonly Budget[];
    categories: readonly Category[];
    exchangeRates: Rates;
    installmentPlans: ScheduleBooks["installmentPlans"];
    installments: ScheduleBooks["installments"];
    mainBudget: readonly MainBudget[];
    outsideMoves: readonly OutsideMove[];
    outsidePayments: readonly OutsidePayment[];
    transactionSplits: readonly StoredPart[];
    transactions: readonly Transaction[];
    transfers: readonly Transfer[];
}

function viewOf(books: LedgerRows, now: number) {
    const settings = settingsOf(books.appMeta);
    const offsetAt = zoneOf(settings.timeZone, books.transactions, now);
    return {
        clock: { now, offsetAt },
        currency: settings.currency,
        rates: rateTableOf(books.exchangeRates),
        settings,
    };
}

// Keyed by the collections each part reads, so editing a category or a budget does not recount every balance.
const glanceBalances = lastBy(
    (
        transactions: readonly Transaction[],
        transfers: readonly Transfer[],
        accounts: readonly Account[],
        installmentPlans: readonly InstallmentPlan[],
        outsidePayments: readonly OutsidePayment[],
        outsideMoves: readonly OutsideMove[],
        currency: string,
        rates: RateTable,
        now: number,
        offsetAt: OffsetAt,
        opening: LedgerOpening | null
    ) => {
        const balances = accountBalances(
            { accounts, installmentPlans, outsideMoves, outsidePayments, transactions, transfers },
            currency,
            rates,
            { now, offsetAt },
            opening
        );
        return {
            ...balances,
            accounts: balances.accounts.map((account) => ({ ...account, look: accountLook(account) })),
        };
    }
);

const glanceUpcoming = lastBy(
    (
        transactions: readonly Transaction[],
        categories: readonly Category[],
        currency: string,
        rates: RateTable,
        now: number,
        offsetAt: OffsetAt
    ) => ledgerUpcoming({ categories, transactions }, currency, rates, { now, offsetAt })
);

const glanceChange = lastBy(
    (
        transactions: readonly Transaction[],
        transfers: readonly Transfer[],
        outsidePayments: readonly OutsidePayment[],
        outsideMoves: readonly OutsideMove[],
        now: number,
        offsetAt: OffsetAt
    ) => nextChangeAt({ outsideMoves, outsidePayments, transactions, transfers }, { now, offsetAt })
);

function glanceOf(
    books: LedgerRows,
    { clock, currency, rates }: ReturnType<typeof viewOf>,
    opening: LedgerOpening | null = null
) {
    const { now, offsetAt } = clock;
    return {
        balances: glanceBalances(
            books.transactions,
            books.transfers,
            books.accounts,
            books.installmentPlans,
            books.outsidePayments,
            books.outsideMoves,
            currency,
            rates,
            now,
            offsetAt,
            opening
        ),
        nextChangeAt: glanceChange(
            books.transactions,
            books.transfers,
            books.outsidePayments,
            books.outsideMoves,
            now,
            offsetAt
        ),
        upcoming: glanceUpcoming(books.transactions, books.categories, currency, rates, now, offsetAt),
    };
}

export function ledgerGlance(books: LedgerRows, now: number, opening: LedgerOpening | null = null) {
    return glanceOf(books, viewOf(books, now), opening);
}

export function ledgerOverview(books: LedgerRows, now: number) {
    const view = viewOf(books, now);
    const { clock, currency, rates, settings } = view;
    const { offsetAt } = clock;
    const spending = { ...books, schedules: schedulesOf(books, settings.installmentsByMonth) };
    return {
        ...glanceOf(books, view),
        budgets: budgetStatus(spending, currency, limitRatesOf(books), clock),
        log: buildLog({
            accounts: new Map(books.accounts.map((row) => [row.localId, row])),
            categories: new Map(live(books.categories).map((row) => [row.localId, row])),
            // Not the stored `day`: that is midnight in the zone the row was saved in, which can split a day.
            clock: {
                dayOf: (row) => isoDay(row.date, offsetAt(row.date)),
                timeOf: (row) => new Date(row.date + offsetAt(row.date)).toISOString().slice(11, 16),
            },
            currency,
            entries: happened(books.transactions, now),
            entriesFull: false,
            limit: MAX_ENTRIES,
            rates,
            transfers: happened(books.transfers, now),
            transfersFull: false,
        }),
        summary: spendingSummary(spending, settings, rates, clock),
    };
}

export type LedgerGlance = ReturnType<typeof ledgerGlance>;
