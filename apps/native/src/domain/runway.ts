import { toAccountKind } from "@outlayr/money/account-kind";
import { restate } from "@outlayr/money/account-overview";
import type { DisplayedBalance } from "@outlayr/money/account-overview";
import { decimalsFor } from "@outlayr/money/currency";
import { utcDateString } from "@outlayr/money/dates";
import { loanDueDate, loanStanding, splitLoanPayment } from "@outlayr/money/loan";
import type { LoanPayment, LoanStanding, LoanTerms } from "@outlayr/money/loan";
import { roundMoney } from "@outlayr/money/round";
import { valueExactIn } from "@outlayr/money/valuation";
import type { RateTable } from "@outlayr/money/valuation";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone, ZonedCalendar } from "@outlayr/money/zoned-calendar";

import { occurrencesBetween } from "./upcoming";

export type RunwaySource =
    | { kind: "transaction"; category: string | null; id: string; recurring: boolean }
    | { kind: "cuota"; planId: string; index: number; count: number; overdue: boolean }
    | { kind: "card"; accountId: string; dueId: string; overdue: boolean }
    | { kind: "debt"; accountId: string }
    | { kind: "loan"; accountId: string; number: number; count: number }
    | { kind: "transfer"; id: string; note: string }
    | { kind: "reserve" };

export interface RunwayEntry {
    id: string;
    date: Date;
    name: string;
    amount: number;
    source: RunwaySource;
}

export interface RunwayRow extends RunwayEntry {
    balance: number;
}

export interface RunwayMonth {
    start: Date;
    end: Date;
    opening: number;
    closing: number;
    income: number;
    outflows: number;
    low: { balance: number; date: Date };
    rows: RunwayRow[];
}

export interface GoalReserve {
    goalId: string;
    name: string;
    saved: number;
    target: number;
    targetDate: Date;
    perPayday: number;
}

export interface RunwayAccount {
    id: string;
    name: string;
    balance: number;
    included: boolean;
    group: "spending" | "savings";
}

export interface Runway {
    status: "setup" | "due" | "projected";
    currency: string;
    exact: boolean;
    months: RunwayMonth[];
    paydays: Date[];
    accounts: RunwayAccount[];
    spending: number;
    reserves: GoalReserve[];
    goalsOn: boolean;
}

export interface RunwayAccountInput {
    id: string;
    name: string;
    kind?: string | null;
    /** In the display currency. */
    balance: number;
    exact?: boolean;
    interestRate?: number | null;
    maturityDate?: Date | null;
}

export interface RunwayTransactionInput {
    accountId: string | null;
    amount: number;
    category: string | null;
    amountUsd?: number | null;
    currency: string | null;
    date: Date;
    exchangeRate?: number | null;
    exchangeRateType?: string | null;
    id: string;
    income: boolean;
    note: string;
    recurringAnchorDay: number | null;
    recurringCoefficient: number | null;
    recurringEndDate?: Date | null;
    recurringType: number;
}

interface RunwayDueBase {
    accountId: string;
    amount: number;
    currency: string;
    dueOn: Date;
    name: string;
}

export interface RunwayCuotaDueInput extends RunwayDueBase {
    kind: "cuota";
    /** Already inside its card's statement, so only the statement is charged. */
    billedIn: string | null;
    count: number;
    index: number;
    overdue: boolean;
    planId: string;
}

export interface RunwayCardDueInput extends RunwayDueBase {
    id: string;
    kind: "card";
}

export interface RunwayDebtDueInput extends RunwayDueBase {
    goalId: string;
    kind: "debt";
    person: boolean;
}

export type RunwayDueInput = RunwayCuotaDueInput | RunwayCardDueInput | RunwayDebtDueInput;

export interface RunwayLoanInput {
    accountId: string;
    currency: string;
    name: string;
    owed: number;
    payments: readonly LoanPayment[];
    terms: LoanTerms;
    trackedSince: Date;
}

export interface RunwayTransferInput {
    date: Date;
    fromAccountId: string;
    fromAmount: number;
    fromCurrency: string;
    id: string;
    note: string;
    /** The installment plans it was recorded against. */
    plans: readonly { amount: number; planId: string }[];
    toAccountId: string;
    toAmount: number;
    toCurrency: string;
}

export interface RunwayGoalInput {
    accountId: string;
    exact?: boolean;
    id: string;
    name: string;
    saved: number;
    target: number;
    targetDate: Date;
}

export interface RunwayInput {
    accounts: readonly RunwayAccountInput[];
    archivedNames?: ReadonlyMap<string, string>;
    currency: string;
    dues: readonly RunwayDueInput[];
    goals: readonly RunwayGoalInput[];
    goalsOn: boolean;
    loans: readonly RunwayLoanInput[];
    now: Date;
    overrides: Readonly<Record<string, boolean>>;
    rates: RateTable;
    transactions: readonly RunwayTransactionInput[];
    transfers: readonly RunwayTransferInput[];
    zone: LedgerZone;
}

interface Ledger {
    calendar: ZonedCalendar;
    currency: string;
    dateKey: string;
    decimals: number;
    end: Date;
    now: Date;
    /** Paydays are listed up to here; a goal past it counts on them repeating. */
    paydayEnd: Date;
    rates: RateTable;
    today: Date;
    todayMs: number;
    zone: LedgerZone;
}

interface AccountClassification {
    accountNames: Map<string, string>;
    accounts: RunwayAccount[];
    assetExact: boolean;
    excludedAssets: Set<string>;
    includedIds: Set<string>;
    spending: number;
}

interface GoalSeed {
    goal: RunwayGoalInput;
    remaining: number;
    saved: number;
    target: number;
    targetDate: Date;
}

interface IncomeDay {
    /** When the last recurring income landing here stops: its end date, or never. Null when none repeats. */
    lastsUntil: number | null;
    value: number;
}

/** What a transfer dated ahead already sends to a card, a debt or a loan. */
interface ScheduledPayment {
    amount: number;
    currency: string;
    dayMs: number;
    planId: string | null;
}

interface OpenBill {
    dayMs: number;
    due: RunwayDueInput;
    open: number;
}

interface EntryProjection {
    entries: RunwayEntry[];
    exact: boolean;
}

interface TransactionProjection extends EntryProjection {
    hasIncomeInWindow: boolean;
    paydays: number[];
    /** The listed paydays that repeat, each with the moment it stops. */
    repeating: { dayMs: number; lastsUntil: number }[];
}

interface ReserveProjection {
    entries: RunwayEntry[];
    reserves: GoalReserve[];
}

function hasFixedYield(account: RunwayAccountInput): boolean {
    return (account.interestRate != null && account.interestRate > 0) || account.maturityDate != null;
}

function entryRank(entry: Pick<RunwayEntry, "amount" | "source">): number {
    if (entry.amount > 0) {
        return 0;
    }
    if (entry.source.kind === "reserve") {
        return 1;
    }
    return 2;
}

function minor(value: number, decimals: number): number {
    const rounded = roundMoney(value, decimals);
    return rounded === 0 ? 0 : rounded;
}

/** The app's own valuation: the USD frozen with the entry, so a hand-picked rate holds. */
function scheduledValue(row: RunwayTransactionInput, { currency, dateKey, rates }: Ledger): DisplayedBalance {
    const valuable = { ...row, amountUsd: row.amountUsd ?? null, dateKey };
    const value = valueExactIn(valuable, currency, rates);
    return { exact: value !== null, value: value ?? 0 };
}

function classifyAccounts(
    inputAccounts: readonly RunwayAccountInput[],
    goals: readonly RunwayGoalInput[],
    overrides: Readonly<Record<string, boolean>>,
    loans: readonly RunwayLoanInput[],
    decimals: number
): AccountClassification {
    const assetAccounts = inputAccounts.filter((account) => toAccountKind(account.kind) === "asset");
    const savingsGoals = goals.filter((goal) => goal.target > 0);
    const defaultSavings = new Set(
        assetAccounts
            .filter((account) => hasFixedYield(account) || savingsGoals.some((goal) => goal.accountId === account.id))
            .map((account) => account.id)
    );
    const unlocked = assetAccounts.filter((account) => !hasFixedYield(account));
    const onlyAccount = unlocked.length === 1 ? unlocked[0]?.id : undefined;
    const accounts: RunwayAccount[] = assetAccounts.map((account) => {
        const savings = defaultSavings.has(account.id);
        // An only account holds the goal and the daily money alike.
        const defaultIncluded = !savings || account.id === onlyAccount;
        const included = overrides[account.id] ?? defaultIncluded;
        return {
            balance: minor(account.balance, decimals),
            group: savings ? "savings" : "spending",
            id: account.id,
            included,
            name: account.name,
        };
    });
    const includedIds = new Set(accounts.filter((account) => account.included).map((account) => account.id));
    const excludedAssets = new Set(
        assetAccounts.filter((account) => !includedIds.has(account.id)).map((account) => account.id)
    );
    const accountNames = new Map(inputAccounts.map((account) => [account.id, account.name]));
    for (const loan of loans) {
        if (!accountNames.has(loan.accountId)) {
            accountNames.set(loan.accountId, loan.name);
        }
    }
    const spending = minor(
        accounts.reduce((sum, account) => (account.included ? sum + account.balance : sum), 0),
        decimals
    );
    return {
        accountNames,
        accounts,
        assetExact: assetAccounts.every((account) => account.exact !== false),
        excludedAssets,
        includedIds,
        spending,
    };
}

function goalSeedsOf(
    { calendar, decimals, todayMs }: Ledger,
    goals: readonly RunwayGoalInput[],
    contributions: ReadonlyMap<string, number>
): GoalSeed[] {
    return goals.flatMap((goal) => {
        if (!(goal.target > 0) || goal.exact === false) {
            return [];
        }
        const targetDate = calendar.startOfDay(goal.targetDate);
        if (targetDate.getTime() < todayMs) {
            return [];
        }
        const saved = minor(goal.saved, decimals);
        const target = minor(goal.target, decimals);
        const remaining = minor(target - saved - (contributions.get(goal.id) ?? 0), decimals);
        if (!(remaining > 0)) {
            return [];
        }
        return [{ goal, remaining, saved, target, targetDate }];
    });
}

/** What scheduled transfers will add to each goal by its date. Goals sharing an account take it soonest first. */
function contributionsOf(
    { calendar, currency, dateKey, decimals, now, rates }: Ledger,
    goals: readonly RunwayGoalInput[],
    transfers: readonly RunwayTransferInput[]
): Map<string, number> {
    const byGoal = new Map<string, number>();
    const taken = new Map<string, number>();
    for (const goal of [...goals].sort((a, b) => a.targetDate.getTime() - b.targetDate.getTime())) {
        const deadline = calendar.nextDayStart(goal.targetDate.getTime()).getTime();
        const arriving = transfers
            .filter(
                (transfer) =>
                    transfer.toAccountId === goal.accountId &&
                    transfer.date.getTime() > now.getTime() &&
                    transfer.date.getTime() < deadline
            )
            .reduce((sum, row) => sum + restate(row.toAmount, row.toCurrency, currency, dateKey, rates).value, 0);
        const used = taken.get(goal.accountId) ?? 0;
        const share = minor(Math.max(0, Math.min(goal.target - goal.saved, arriving - used)), decimals);
        taken.set(goal.accountId, used + share);
        byGoal.set(goal.id, share);
    }
    return byGoal;
}

/** Listing stops after a year: a goal decades out would otherwise expand thousands of occurrences. */
function paydaysThrough({ calendar, end, paydayEnd }: Ledger, seeds: readonly GoalSeed[]): Date {
    let through = end;
    for (const { targetDate } of seeds) {
        const dayAfter = calendar.nextDayStart(targetDate.getTime());
        if (dayAfter.getTime() > through.getTime()) {
            through = dayAfter;
        }
    }
    return through.getTime() > paydayEnd.getTime() ? paydayEnd : through;
}

/** Days whose whole income reaches half of the largest day's. */
function paydaysOf(incomeByDay: ReadonlyMap<number, IncomeDay>): Pick<TransactionProjection, "paydays" | "repeating"> {
    const largest = Math.max(0, ...[...incomeByDay.values()].map((day) => day.value));
    const paydays = [...incomeByDay].filter(([, day]) => day.value > 0 && day.value * 2 >= largest);
    return {
        paydays: paydays.map(([dayMs]) => dayMs).sort((a, b) => a - b),
        repeating: paydays.flatMap(([dayMs, { lastsUntil }]) => (lastsUntil === null ? [] : [{ dayMs, lastsUntil }])),
    };
}

function projectTransactions(
    ledger: Ledger,
    transactions: readonly RunwayTransactionInput[],
    includedIds: ReadonlySet<string>,
    seeds: readonly GoalSeed[]
): TransactionProjection {
    const { calendar, decimals, end, now, today, todayMs, zone } = ledger;
    const own = transactions.filter((row) => row.accountId === null || includedIds.has(row.accountId));
    const income = own.filter((row) => row.income);
    const expenses = own.filter((row) => !row.income);
    const occurrences = [
        ...occurrencesBetween(income, now, today, paydaysThrough(ledger, seeds), zone),
        ...occurrencesBetween(expenses, now, today, end, zone),
    ];
    const entries: RunwayEntry[] = [];
    const incomeByDay = new Map<number, IncomeDay>();
    let exact = true;
    let hasIncomeInWindow = false;
    for (const row of occurrences) {
        const occurrenceDay = calendar.startOfDay(row.date);
        const dayMs = occurrenceDay.getTime();
        const converted = scheduledValue(row, ledger);
        if (!converted.exact) {
            exact = false;
        }
        const value = minor(converted.value, decimals);
        if (row.income) {
            const held = incomeByDay.get(dayMs);
            const lastsUntil =
                row.recurringType > 0 ? (row.recurringEndDate?.getTime() ?? Number.POSITIVE_INFINITY) : null;
            incomeByDay.set(dayMs, {
                lastsUntil: Math.max(lastsUntil ?? 0, held?.lastsUntil ?? 0) || null,
                value: minor(value + (held?.value ?? 0), decimals),
            });
            if (dayMs < end.getTime()) {
                hasIncomeInWindow = true;
            }
        }
        if (dayMs < todayMs || dayMs >= end.getTime()) {
            continue;
        }
        entries.push({
            amount: minor(row.income ? value : -value, decimals),
            date: occurrenceDay,
            id: `transaction:${row.id}:${calendar.dayKey(dayMs)}`,
            name: row.note.trim() || row.category || "",
            source: { category: row.category, id: row.id, kind: "transaction", recurring: row.recurringType > 0 },
        });
    }
    return { entries, exact, hasIncomeInWindow, ...paydaysOf(incomeByDay) };
}

function scheduledPayments(
    { calendar, end, now }: Ledger,
    transfers: readonly RunwayTransferInput[]
): Map<string, ScheduledPayment[]> {
    const byAccount = new Map<string, ScheduledPayment[]>();
    // A payment just past the forecast can still be the late one for a payoff inside it.
    const through = end.getTime() + LATE_PAYMENT_MS;
    for (const transfer of transfers) {
        const dayMs = calendar.startOfDay(transfer.date).getTime();
        if (transfer.date.getTime() <= now.getTime() || dayMs >= through) {
            continue;
        }
        const named = transfer.plans.reduce((sum, plan) => sum + plan.amount, 0);
        const parts = [...transfer.plans, { amount: transfer.toAmount - named, planId: null }]
            .filter((part) => part.amount > 0)
            .map((part) => ({ ...part, currency: transfer.toCurrency, dayMs }));
        byAccount.set(transfer.toAccountId, [...(byAccount.get(transfer.toAccountId) ?? []), ...parts]);
    }
    return byAccount;
}

const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

/** Past half a monthly cycle, a payment is taken as the next bill's rather than a late one for this. */
const LATE_PAYMENT_MS = 15 * 24 * 60 * 60 * 1000;

function byDistanceFrom(dayMs: number) {
    return (a: { dayMs: number }, b: { dayMs: number }) =>
        Math.abs(a.dayMs - dayMs) - Math.abs(b.dayMs - dayMs) || a.dayMs - b.dayMs;
}

function isBilled({ due }: OpenBill): boolean {
    return due.kind === "cuota" && due.billedIn !== null;
}

/** An account edited to another currency keeps the transfers written in the old one. */
function paymentsIn(
    { dateKey, rates }: Ledger,
    payments: readonly ScheduledPayment[],
    currency: string
): ScheduledPayment[] {
    return payments
        .map((payment) => ({
            ...payment,
            amount: restate(payment.amount, payment.currency, currency, dateKey, rates).value,
        }))
        .sort((a, b) => a.dayMs - b.dayMs);
}

/** The bills a payment goes to, first to last: its plan's own, or whatever falls due nearest to it. */
function billsFor(payment: ScheduledPayment, bills: readonly OpenBill[]): OpenBill[] {
    const nearestFirst = bills.filter((bill) => bill.open > 0).sort(byDistanceFrom(payment.dayMs));
    const own = nearestFirst.filter(({ due }) => due.kind === "cuota" && due.planId === payment.planId);
    if (own.length > 0) {
        return own;
    }
    const inTime = nearestFirst.filter((bill) => !isBilled(bill) && payment.dayMs - bill.dayMs <= LATE_PAYMENT_MS);
    const [nearest] = inTime;
    // One payment can clear a card's two statements, so what the nearest leaves goes to the other.
    return inTime.filter(
        (bill) => bill.dayMs === nearest?.dayMs || (nearest?.due.kind === "card" && bill.due.kind === "card")
    );
}

/** What one account still asks for once its scheduled payments are taken off. */
function openBillsOf(
    ledger: Ledger,
    dues: readonly RunwayDueInput[],
    scheduled: readonly ScheduledPayment[]
): OpenBill[] {
    const { calendar, todayMs } = ledger;
    const payments = paymentsIn(ledger, scheduled, dues[0]?.currency ?? ledger.currency);
    const all = dues.map((due) => ({
        dayMs: Math.max(todayMs, calendar.startOfDay(due.dueOn).getTime()),
        due,
        open: due.amount,
    }));
    const bills = all.filter(({ due }) => due.kind !== "debt");
    const statementOf = ({ due: cuota }: OpenBill) =>
        cuota.kind === "cuota" ? bills.find(({ due }) => due.kind === "card" && due.id === cuota.billedIn) : undefined;
    // Payments that name a plan go first, so an unnamed one never takes the bill they are for.
    const namedFirst = [...payments].sort((a, b) => Number(a.planId === null) - Number(b.planId === null));
    for (const payment of namedFirst) {
        let left = payment.amount;
        for (const bill of billsFor(payment, bills)) {
            const billedIn = statementOf(bill);
            const covered = Math.min(left, bill.open, billedIn?.open ?? bill.open);
            const decimals = decimalsFor(bill.due.currency);
            bill.open = roundMoney(bill.open - covered, decimals);
            if (billedIn !== undefined) {
                billedIn.open = roundMoney(billedIn.open - covered, decimals);
            }
            left = roundMoney(left - covered, decimals);
        }
    }
    const open = bills.filter((bill) => bill.open > 0 && !isBilled(bill));
    const payoff = all.find(({ due }) => due.kind === "debt");
    if (payoff === undefined) {
        return open;
    }
    // A payoff is the whole balance: whatever is paid by then comes off, a payment already scheduled a few days late
    // included, and nothing is left to bill after it.
    const before = open.filter((bill) => bill.dayMs <= payoff.dayMs);
    const paid = payments.filter((payment) => payment.dayMs - payoff.dayMs <= LATE_PAYMENT_MS);
    const rest = roundMoney(
        payoff.open -
            before.reduce((sum, bill) => sum + bill.open, 0) -
            paid.reduce((sum, payment) => sum + payment.amount, 0),
        decimalsFor(payoff.due.currency)
    );
    return rest > 0 ? [...before, { ...payoff, open: rest }] : before;
}

function dueSource(due: RunwayDueInput, overdue: boolean): RunwaySource {
    if (due.kind === "cuota") {
        return { count: due.count, index: due.index, kind: "cuota", overdue, planId: due.planId };
    }
    return due.kind === "card"
        ? { accountId: due.accountId, dueId: due.id, kind: "card", overdue }
        : { accountId: due.accountId, kind: "debt" };
}

function dueKey(due: RunwayDueInput): string {
    if (due.kind === "cuota") {
        return `${due.planId}:${due.index}`;
    }
    return due.kind === "card" ? due.id : due.goalId;
}

function projectDues(
    ledger: Ledger,
    dues: readonly RunwayDueInput[],
    payments: ReadonlyMap<string, readonly ScheduledPayment[]>
): EntryProjection {
    const { calendar, currency, dateKey, decimals, end, rates, todayMs } = ledger;
    const entries: RunwayEntry[] = [];
    let exact = true;
    for (const accountId of new Set(dues.map((due) => due.accountId))) {
        const own = dues.filter((due) => due.accountId === accountId);
        for (const { dayMs, due, open } of openBillsOf(ledger, own, payments.get(accountId) ?? [])) {
            if (dayMs >= end.getTime()) {
                continue;
            }
            const converted = restate(open, due.currency, currency, dateKey, rates);
            if (!converted.exact) {
                exact = false;
            }
            entries.push({
                amount: minor(-converted.value, decimals),
                date: new Date(dayMs),
                id: `${due.kind}:${dueKey(due)}`,
                name: due.name,
                source: dueSource(due, calendar.startOfDay(due.dueOn).getTime() < todayMs),
            });
        }
    }
    return { entries, exact };
}

function unpaidInstallments(standing: LoanStanding): { due: Date; number: number }[] {
    const unpaid = standing.installments
        .filter((installment) => installment.status !== "paid")
        .map((installment) => ({ due: installment.due, number: installment.number }));
    const { next } = standing;
    if (next !== null && !unpaid.some((installment) => installment.number === next.number)) {
        unpaid.push({ due: next.due, number: next.number });
    }
    return unpaid.sort((a, b) => a.number - b.number);
}

function projectLoan(
    ledger: Ledger,
    loan: RunwayLoanInput,
    payoff: RunwayDueInput | undefined,
    payments: readonly ScheduledPayment[]
): EntryProjection {
    const { calendar, currency, dateKey, decimals, end, now, rates, todayMs } = ledger;
    const entries: RunwayEntry[] = [];
    let exact = true;
    const loanDecimals = decimalsFor(loan.currency);
    const standing = loanStanding({
        calendar,
        decimals: loanDecimals,
        owed: loan.owed,
        payments: loan.payments,
        terms: loan.terms,
        today: now,
        trackedSince: loan.trackedSince,
    });
    if (standing.paidOff) {
        return { entries, exact };
    }
    const pay = (amount: number, dayMs: number, id: string, source: RunwaySource) => {
        if (!(amount > 0) || dayMs >= end.getTime()) {
            return;
        }
        const converted = restate(amount, loan.currency, currency, dateKey, rates);
        if (!converted.exact) {
            exact = false;
        }
        entries.push({
            amount: minor(-converted.value, decimals),
            date: new Date(dayMs),
            id,
            name: loan.name,
            source,
        });
    };
    const scheduled = paymentsIn(ledger, payments, loan.currency);
    const payoffMs = payoff === undefined ? null : calendar.startOfDay(payoff.dueOn).getTime();
    const dayOf = (due: Date) => Math.max(todayMs, calendar.startOfDay(due).getTime());
    let installments = unpaidInstallments(standing).map(({ due, number }) => ({ dayMs: dayOf(due), number }));
    const lastNumber = Math.max(standing.installments.length, ...installments.map((row) => row.number));
    // Like `loanStanding`, each payment stands for one installment whatever its size. Its interest is an entry of
    // its own, so only the principal moves the balance here. One past the forecast is not for a row inside it.
    for (const payment of scheduled.filter((row) => row.dayMs < end.getTime())) {
        const [paid] = [...installments].sort(byDistanceFrom(payment.dayMs));
        installments = installments.filter((row) => row !== paid);
    }
    // Small payments can use up the term with money still owed: it falls due the month after, again as there.
    const extra = { dayMs: dayOf(loanDueDate(loan.terms, lastNumber + 1, calendar)), number: lastNumber + 1 };
    const principalBy = (from: number, to: number) =>
        scheduled.reduce((sum, row) => (row.dayMs > from && row.dayMs <= to ? sum + row.amount : sum), 0);
    let remaining = roundMoney(Math.max(0, loan.owed), loanDecimals);
    let settledMs = Number.NEGATIVE_INFINITY;
    const settleThrough = (dayMs: number) => {
        remaining = roundMoney(Math.max(0, remaining - principalBy(settledMs, dayMs)), loanDecimals);
        settledMs = Math.max(settledMs, dayMs);
    };
    for (const { dayMs, number } of [...installments, extra]) {
        if (payoffMs !== null && dayMs > payoffMs) {
            break;
        }
        settleThrough(dayMs);
        if (!(remaining > 0) || !(loan.terms.payment > 0)) {
            break;
        }
        // The last installment clears whatever is left, as `loanStanding` does for the next payment.
        const payment = number >= loan.terms.termMonths ? Number.POSITIVE_INFINITY : loan.terms.payment;
        const split = splitLoanPayment(remaining, loan.terms.annualRate, payment, loanDecimals);
        remaining = roundMoney(remaining - split.principal, loanDecimals);
        pay(roundMoney(split.interest + split.principal, loanDecimals), dayMs, `loan:${loan.accountId}:${number}`, {
            accountId: loan.accountId,
            count: Math.max(lastNumber, number),
            kind: "loan",
            number,
        });
    }
    if (payoff !== undefined && payoffMs !== null) {
        settleThrough(payoffMs + LATE_PAYMENT_MS);
        pay(remaining, payoffMs, `debt:${dueKey(payoff)}`, { accountId: loan.accountId, kind: "debt" });
    }
    return { entries, exact };
}

function projectTransfers(
    ledger: Ledger,
    transfers: readonly RunwayTransferInput[],
    includedIds: ReadonlySet<string>,
    nameOf: (id: string) => string
): EntryProjection {
    const { calendar, currency, dateKey, decimals, end, now, rates, todayMs } = ledger;
    const entries: RunwayEntry[] = [];
    let exact = true;
    for (const transfer of transfers) {
        if (!(transfer.date.getTime() > now.getTime())) {
            continue;
        }
        const day = calendar.startOfDay(transfer.date);
        if (day.getTime() < todayMs || day.getTime() >= end.getTime()) {
            continue;
        }
        const fromIncluded = includedIds.has(transfer.fromAccountId);
        const toIncluded = includedIds.has(transfer.toAccountId);
        if (fromIncluded === toIncluded) {
            continue;
        }
        const amount = fromIncluded
            ? restate(transfer.fromAmount, transfer.fromCurrency, currency, dateKey, rates)
            : restate(transfer.toAmount, transfer.toCurrency, currency, dateKey, rates);
        if (!amount.exact) {
            exact = false;
        }
        entries.push({
            amount: minor(fromIncluded ? -amount.value : amount.value, decimals),
            date: day,
            id: `transfer:${transfer.id}`,
            name: `${nameOf(transfer.fromAccountId)} → ${nameOf(transfer.toAccountId)}`,
            source: { id: transfer.id, kind: "transfer", note: transfer.note.trim() },
        });
    }
    return { entries, exact };
}

function projectReserves(
    ledger: Ledger,
    seeds: readonly GoalSeed[],
    { paydays, repeating }: Pick<TransactionProjection, "paydays" | "repeating">,
    goalsOn: boolean
): ReserveProjection {
    const { calendar, decimals, end, todayMs } = ledger;
    const reserves: GoalReserve[] = [];
    const remainingByGoal = new Map<string, number>();
    for (const seed of seeds) {
        const targetMs = seed.targetDate.getTime();
        const listed = paydays.filter((dayMs) => dayMs >= todayMs && dayMs <= targetMs).length;
        // Past the listed year, each payday comes back on its date until its income ends.
        const later = repeating.reduce(
            (sum, { dayMs, lastsUntil }) =>
                sum + Math.max(0, Math.floor((Math.min(targetMs, lastsUntil) - dayMs) / YEAR_MS)),
            0
        );
        const count = listed + later;
        if (count === 0) {
            continue;
        }
        reserves.push({
            goalId: seed.goal.id,
            name: seed.goal.name,
            perPayday: Math.ceil(seed.remaining / count),
            saved: seed.saved,
            target: seed.target,
            targetDate: seed.targetDate,
        });
        remainingByGoal.set(seed.goal.id, seed.remaining);
    }
    if (!goalsOn) {
        return { entries: [], reserves };
    }
    const entries: RunwayEntry[] = [];
    const goals = reserves.map((reserve) => ({
        perPayday: reserve.perPayday,
        remaining: remainingByGoal.get(reserve.goalId) ?? 0,
        targetMs: reserve.targetDate.getTime(),
    }));
    for (const dayMs of paydays) {
        if (dayMs < todayMs || dayMs >= end.getTime()) {
            continue;
        }
        let total = 0;
        for (const goal of goals) {
            if (dayMs > goal.targetMs) {
                continue;
            }
            const share = Math.min(goal.perPayday, goal.remaining);
            goal.remaining = minor(goal.remaining - share, decimals);
            total = minor(total + share, decimals);
        }
        if (!(total > 0)) {
            continue;
        }
        entries.push({
            amount: minor(-total, decimals),
            date: new Date(dayMs),
            id: `reserve:${calendar.dayKey(dayMs)}`,
            name: "Reserve",
            source: { kind: "reserve" },
        });
    }
    return { entries, reserves };
}

function buildMonths(ledger: Ledger, entries: readonly RunwayEntry[], spending: number): RunwayMonth[] {
    const { calendar, decimals, today } = ledger;
    const monthOne = calendar.monthPeriodStart(today, 1, 1);
    const monthTwo = calendar.monthPeriodStart(today, 1, 2);
    const end = calendar.monthPeriodStart(today, 1, 3);
    const bounds = [
        { end: monthOne, start: today },
        { end: monthTwo, start: monthOne },
        { end, start: monthTwo },
    ];
    const months: RunwayMonth[] = [];
    let opening = spending;
    for (const { start, end: monthEnd } of bounds) {
        const rows: RunwayRow[] = [];
        let balance = opening;
        let income = 0;
        let outflows = 0;
        let low = { balance: opening, date: start };
        const monthEntries = entries.filter(
            (entry) => entry.date.getTime() >= start.getTime() && entry.date.getTime() < monthEnd.getTime()
        );
        let dayMs: number | null = null;
        for (const entry of monthEntries) {
            const entryDay = entry.date.getTime();
            if (dayMs !== null && entryDay !== dayMs && balance < low.balance) {
                low = { balance, date: new Date(dayMs) };
            }
            dayMs = entryDay;
            balance = minor(balance + entry.amount, decimals);
            rows.push({ ...entry, balance });
            if (entry.amount > 0) {
                income = minor(income + entry.amount, decimals);
            } else if (entry.amount < 0) {
                outflows = minor(outflows - entry.amount, decimals);
            }
        }
        if (dayMs !== null && balance < low.balance) {
            low = { balance, date: new Date(dayMs) };
        }
        months.push({
            closing: balance,
            end: monthEnd,
            income,
            low,
            opening,
            outflows,
            rows,
            start,
        });
        opening = balance;
    }
    return months;
}

function statusOf(
    accounts: readonly RunwayAccount[],
    entries: readonly RunwayEntry[],
    hasIncomeInWindow: boolean
): Runway["status"] {
    if (accounts.some((account) => account.included) && hasIncomeInWindow) {
        return "projected";
    }
    return entries.some((entry) => entry.amount < 0) ? "due" : "setup";
}

export function projectRunway(input: RunwayInput): Runway {
    const {
        accounts: inputAccounts,
        currency,
        dues,
        goals,
        goalsOn,
        loans,
        now,
        overrides,
        rates,
        transactions,
        transfers,
        zone,
    } = input;
    const calendar = zonedCalendar(zone);
    const today = calendar.startOfDay(now);
    const ledger: Ledger = {
        calendar,
        currency,
        dateKey: utcDateString(now.getTime()),
        decimals: decimalsFor(currency),
        end: calendar.monthPeriodStart(today, 1, 3),
        now,
        paydayEnd: calendar.addMonths(today, 12),
        rates,
        today,
        todayMs: today.getTime(),
        zone,
    };
    const classification = classifyAccounts(inputAccounts, goals, overrides, loans, ledger.decimals);
    const loanIds = new Set(loans.map((loan) => loan.accountId));
    const nameOf = (id: string): string => classification.accountNames.get(id) ?? input.archivedNames?.get(id) ?? "–";
    const seeds = goalSeedsOf(ledger, goals, contributionsOf(ledger, goals, transfers));

    const projected = projectTransactions(ledger, transactions, classification.includedIds, seeds);
    const payments = scheduledPayments(ledger, transfers);
    const duesProjection = projectDues(
        ledger,
        dues.filter(
            (due) =>
                !(due.kind === "debt" && loanIds.has(due.accountId)) &&
                !classification.excludedAssets.has(due.accountId)
        ),
        payments
    );
    const loanProjections = loans.map((loan) =>
        projectLoan(
            ledger,
            loan,
            dues.find((due) => due.kind === "debt" && due.accountId === loan.accountId),
            payments.get(loan.accountId) ?? []
        )
    );
    const transfersProjection = projectTransfers(ledger, transfers, classification.includedIds, nameOf);
    const reserveProjection = projectReserves(ledger, seeds, projected, goalsOn);
    const entries = [
        ...projected.entries,
        ...duesProjection.entries,
        ...loanProjections.flatMap((loan) => loan.entries),
        ...transfersProjection.entries,
        ...reserveProjection.entries,
    ].sort((a, b) => a.date.getTime() - b.date.getTime() || entryRank(a) - entryRank(b) || a.id.localeCompare(b.id));
    // A goal that can't be converted reserves nothing, so the forecast reads high.
    const reservesExact =
        !goalsOn || goals.every((goal) => goal.exact !== false || goal.targetDate.getTime() < ledger.todayMs);
    const exact =
        classification.assetExact &&
        reservesExact &&
        projected.exact &&
        duesProjection.exact &&
        loanProjections.every((loan) => loan.exact) &&
        transfersProjection.exact;
    return {
        accounts: classification.accounts,
        currency,
        exact,
        goalsOn,
        months: buildMonths(ledger, entries, classification.spending),
        paydays: projected.paydays.filter((dayMs) => dayMs < ledger.end.getTime()).map((dayMs) => new Date(dayMs)),
        reserves: reserveProjection.reserves,
        spending: classification.spending,
        status: statusOf(classification.accounts, entries, projected.hasIncomeInWindow),
    };
}
