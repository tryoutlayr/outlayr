import type { BudgetWindow } from "@outlayr/money/budget-window";
import { decimalsFor } from "@outlayr/money/currency";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { roundMoney } from "@outlayr/money/round";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import type { DuePayment } from "@/data/due-payments";

import { budgetPace } from "./budget-math";
import type { OriAbout } from "./ori-open";
import type { Runway, RunwayRow } from "./runway";
import type { WeekRecap } from "./week-recap";

export interface TodayBill {
    /** Ending it deletes the charge ahead, which for someone else's is up to them or the owner. */
    canEnd: boolean;
    date: Date;
    id: string;
    updatedAt: Date;
    feeUpdatedAt: Date | null;
    recurringType: number;
    recurringEndDate: Date | null;
}

export type TodayChange =
    | { kind: "move"; bill: TodayBill; payday: Date }
    | { kind: "cancel"; bill: TodayBill }
    | { kind: "raise"; budget: TodayBudget; amount: number };

export function canMoveBill(bill: TodayBill, payday: Date, zone: LedgerZone) {
    const { firstOfMonth, startOfDay } = zonedCalendar(zone);
    if (startOfDay(bill.date) >= startOfDay(payday)) {
        return false;
    }
    if (bill.recurringType === RECURRING_TYPE.none) {
        return true;
    }
    return (
        (bill.recurringType === RECURRING_TYPE.monthly || bill.recurringType === RECURRING_TYPE.yearly) &&
        firstOfMonth(bill.date).getTime() === firstOfMonth(payday).getTime() &&
        (bill.recurringEndDate === null || startOfDay(payday) <= startOfDay(bill.recurringEndDate))
    );
}

export interface TodayBudget {
    id: string;
    main: boolean;
    name: string;
    amount: number;
    spent: number;
    currency: string;
    carry: number;
    window: BudgetWindow;
    updatedAt: Date;
}

interface Scheduled {
    name: string;
    date: Date;
    amount: number;
    currency: string;
}

export interface TodayCharge extends Scheduled {
    account: string | null;
    bill: TodayBill;
    feeId: string | null;
    first: boolean;
}

export interface Dismissal {
    key: string;
    until: number;
}

type Recap = Pick<WeekRecap, "entries" | "spent" | "priorSpent" | "priorEntries" | "topCategory">;
export interface TodayInput {
    about?: OriAbout;
    runway: Runway;
    dues: readonly DuePayment[];
    charges: readonly TodayCharge[];
    budgets: readonly TodayBudget[];
    scheduled: boolean;
    recap: Recap | null;
    firstWeekday: number;
    dismissals: readonly Dismissal[];
    now: Date;
    zone: LedgerZone;
}

export function activeDismissals(dismissals: readonly Dismissal[], now: Date) {
    return dismissals.filter(({ until }) => until > now.getTime());
}

export function roundRaise(limit: number, spent: number, currency: string) {
    const scale = 10 ** decimalsFor(currency);
    const minor = Math.round(limit * scale);
    const increase = Math.max(1, Math.ceil(minor / 10));
    const base = 10 ** Math.floor(Math.log10(increase));
    const step = [base, 2 * base, 5 * base].find((value) => value >= increase) ?? 10 * base;
    const target = Math.max(minor + increase, Math.floor(spent * scale) + 1);
    return (Math.ceil(target / step) * step) / scale;
}

function shortMath(rows: RunwayRow[], decimals: number) {
    if (rows.length <= 5) {
        return { rows, more: null };
    }
    const largest = new Set([...rows].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)).slice(0, 4));
    const other = rows.filter((row) => !largest.has(row));
    return {
        rows: rows.filter((row) => largest.has(row)),
        more: {
            count: other.length,
            amount: roundMoney(
                other.reduce((sum, row) => sum + row.amount, 0),
                decimals
            ),
        },
    };
}

function sameDue({ date, source }: RunwayRow, due: DuePayment) {
    if (due.kind === "cuota") {
        return source.kind === "cuota" && source.planId === due.planId && source.index === due.index;
    }
    if (due.kind === "card") {
        return source.kind === "card" && source.accountId === due.accountId && date.getTime() === due.dueOn.getTime();
    }
    return (source.kind === "loan" || source.kind === "debt") && source.accountId === due.accountId;
}

// Runway books income first. A moved expense can land last on payday since every other debit only lowers the balance.
function coveredAfterMove(rows: readonly RunwayRow[], bill: RunwayRow, charge: TodayCharge, runway: Runway) {
    const decimals = decimalsFor(runway.currency);
    let balance = runway.spending;
    let debit = bill.amount;
    let feePending = charge.feeId !== null;
    for (const entry of rows) {
        if (entry === bill) {
            continue;
        }
        if (
            entry.source.kind === "transaction" &&
            entry.source.id === charge.feeId &&
            entry.date.getTime() === bill.date.getTime()
        ) {
            debit += entry.amount;
            feePending = false;
            continue;
        }
        balance = roundMoney(balance + entry.amount, decimals);
        if (balance < 0) {
            return false;
        }
    }
    // A projected fee is still attached to the old carrier and won't enter Runway until handover.
    if (feePending) {
        return charge.currency === runway.currency && roundMoney(balance - charge.amount, decimals) >= 0;
    }
    return roundMoney(balance + debit, decimals) >= 0;
}

export function shortfall({ runway, now, zone, charges }: Pick<TodayInput, "runway" | "now" | "zone" | "charges">) {
    const { startOfDay } = zonedCalendar(zone);
    const today = startOfDay(now);
    const payday = runway.paydays.find((day) => day > today);
    if (runway.status !== "projected" || runway.spending < 0 || !payday) {
        return null;
    }
    const rows = runway.months.flatMap((month) => month.rows).filter((row) => row.date <= payday);
    const index = rows.findIndex((row) => row.balance < 0);
    const row = rows[index];
    if (!row) {
        return null;
    }
    const { source } = row;
    const charge =
        source.kind === "transaction"
            ? charges.find(
                  (item) =>
                      (item.bill.id === source.id || item.feeId === source.id) &&
                      startOfDay(item.date).getTime() === row.date.getTime()
              )
            : undefined;
    const decimals = decimalsFor(runway.currency);
    const move =
        charge?.first &&
        source.kind === "transaction" &&
        source.id === charge.bill.id &&
        canMoveBill(charge.bill, payday, zone) &&
        coveredAfterMove(rows, row, charge, runway)
            ? charge.bill
            : null;
    return {
        row,
        payday,
        move,
        charge,
        exact: runway.exact,
        spending: runway.spending,
        math: shortMath(rows.slice(0, index + 1), decimals),
    };
}

type BudgetMatter = { budget: TodayBudget; dismiss: Dismissal } & (
    | { kind: "overBudget" }
    | { kind: "budget"; raise: number | null }
);
export type TodayMatter =
    | ({ kind: "short"; dismiss: Dismissal } & NonNullable<ReturnType<typeof shortfall>>)
    | { kind: "due"; due: DuePayment; dismiss: Dismissal }
    | { kind: "charge"; charge: TodayCharge; dismiss: Dismissal }
    | BudgetMatter;

interface TodayBase {
    currency: string;
    now: Date;
    fact: Recap | null;
}

export type OriToday =
    | { kind: "nothing" }
    | (TodayBase &
          (
              | { kind: "clear"; next: Scheduled | null; calm: boolean }
              | { kind: "matters"; matters: readonly [TodayMatter, ...TodayMatter[]] }
          ));

function matchesBudget(budget: TodayBudget, about?: OriAbout) {
    return about?.kind === "budget" && (budget.id === about.id || (budget.main && about.id === "overall"));
}

function budgetMatters(budgets: readonly TodayBudget[], now: Date, about?: OriAbout) {
    const over: BudgetMatter[] = [];
    const near: BudgetMatter[] = [];
    for (const budget of budgets) {
        const { amount, spent, window, carry, currency } = budget;
        const key = `${budget.id}:${window.start.getTime()}`;
        const until = window.end.getTime();
        if (spent > amount) {
            over.push({ budget, kind: "overBudget", dismiss: { key: `overBudget:${key}`, until } });
        } else if (
            amount > 0 &&
            (matchesBudget(budget, about) ||
                (spent >= amount * 0.8 && spent / amount > budgetPace(window, now).elapsed))
        ) {
            near.push({
                budget,
                kind: "budget",
                raise: carry === 0 ? roundRaise(amount, spent, currency) : null,
                dismiss: { key: `budget:${key}`, until },
            });
        }
    }
    return { over, near };
}

function matchesDue(due: DuePayment, about?: OriAbout) {
    return due.kind === "cuota"
        ? about?.kind === "installment" && due.planId === about.id
        : about?.kind === "account" && due.accountId === about.id;
}

function requestedCharge(charges: readonly TodayCharge[], now: Date, about?: OriAbout) {
    if (about?.kind !== "charge") {
        return undefined;
    }
    return charges
        .filter((item) => item.bill.id === about.id && item.date > now)
        .sort((a, b) => a.date.getTime() - b.date.getTime())[0];
}

function todayMatters(input: TodayInput, until: number, after: Date) {
    const { about, now, zone, charges, dues, budgets } = input;
    const { startOfDay, addDays } = zonedCalendar(zone);
    const matters: TodayMatter[] = [];
    const short = shortfall(input);
    const sortedDues = [...dues].sort((a, b) => a.dueOn.getTime() - b.dueOn.getTime());
    const askedDue = sortedDues.find((due) => matchesDue(due, about));
    const askedCharge = requestedCharge(charges, now, about);
    let requested: TodayMatter | undefined;
    const sameBill =
        short &&
        ((askedDue && sameDue(short.row, askedDue)) || (askedCharge && short.charge?.bill.id === askedCharge.bill.id));
    if (short && !sameBill) {
        matters.push({ ...short, kind: "short", dismiss: { key: "short", until } });
    }
    if (about?.kind === "short") {
        [requested] = matters;
    }
    for (const due of sortedDues) {
        if (due === askedDue || (due.dueOn < after && !(short && sameDue(short.row, due)))) {
            const matter: TodayMatter = { kind: "due", due, dismiss: { key: `due:${due.id}`, until } };
            matters.push(matter);
            if (due === askedDue) {
                requested = matter;
            }
        }
    }
    const { over, near } = budgetMatters(budgets, now, about);
    if (about?.kind === "budget") {
        requested = [...over, ...near].find((item) => matchesBudget(item.budget, about));
    }
    matters.push(...over);
    const seen = new Set<string>();
    for (const charge of [...charges].sort((a, b) => b.amount - a.amount || a.date.getTime() - b.date.getTime())) {
        if (
            charge.date <= now ||
            (charge !== askedCharge &&
                (charge.date >= after ||
                    charge.bill.id === short?.charge?.bill.id ||
                    charge.bill.id === askedCharge?.bill.id)) ||
            seen.has(charge.bill.id)
        ) {
            continue;
        }
        seen.add(charge.bill.id);
        const key = `charge:${charge.bill.id}:${charge.date.getTime()}`;
        const matter: TodayMatter = {
            kind: "charge",
            charge,
            dismiss: { key, until: startOfDay(addDays(charge.date, 1)).getTime() },
        };
        matters.push(matter);
        if (charge === askedCharge) {
            requested = matter;
        }
    }
    matters.push(...near);
    return { matters, requested };
}

export function oriToday(input: TodayInput): OriToday {
    const { now, zone, charges, dues, budgets, runway, recap, firstWeekday } = input;
    const { startOfDay, addDays, startOfWeek } = zonedCalendar(zone);
    const today = startOfDay(now);
    const tomorrow = startOfDay(addDays(today, 1));
    const after = startOfDay(addDays(today, 2));
    const until = tomorrow.getTime();
    const dismissed = new Set(activeDismissals(input.dismissals, now).map((item) => item.key));
    const { matters, requested } = todayMatters(input, until, after);
    const visible = matters.filter((item) => item !== requested && !dismissed.has(item.dismiss.key));
    if (requested) {
        visible.unshift(requested);
    }
    const [first, ...rest] = visible.slice(0, 3);
    const weekStart = startOfWeek(now, firstWeekday);
    const fact = rest.length === 0 && recap?.entries && today < startOfDay(addDays(weekStart, 4)) ? recap : null;
    const base = { fact, now, currency: runway.currency };
    if (first) {
        return { ...base, kind: "matters", matters: [first, ...rest] };
    }
    const upcoming = [
        ...charges,
        ...dues,
        ...runway.months.flatMap((month) =>
            month.rows
                .filter((row) => row.amount > 0 || row.source.kind === "transfer" || row.source.kind === "loan")
                .map((row) => ({
                    name: row.name,
                    date: row.date,
                    amount: Math.abs(row.amount),
                    currency: runway.currency,
                }))
        ),
    ];
    if (!input.scheduled && !budgets.length && !upcoming.length) {
        return { kind: "nothing" };
    }
    const end = startOfDay(addDays(today, 31));
    const next =
        upcoming
            .filter((item) => item.date >= today && item.date < end)
            .sort((a, b) => a.date.getTime() - b.date.getTime())[0] ?? null;
    // Putting a problem off doesn't solve it, so Ori can't call the day good.
    const calm = runway.spending >= 0 && matters.every((item) => item.kind === "charge" || item.kind === "budget");
    return { ...base, kind: "clear", next, calm };
}
