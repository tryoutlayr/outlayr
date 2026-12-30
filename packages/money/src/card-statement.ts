import { decimalsFor } from "./currency";
import { DAY_MS, wallDay, wallNoon } from "./ledger-zone";
import { roundMoney } from "./round";

/** Every day is a "YYYY-MM-DD" in the ledger's zone. */
export interface StatementCycle {
    closedOn: string;
    dueOn: string;
    /** The last day the bank can move `dueOn` to: past it the next statement is due. */
    latestDueOn: string;
    nextCloseOn: string;
    /** Where the monthly payment day falls. What a statement bills goes by it, wherever the bank moved `dueOn`. */
    scheduledDueOn: string;
}

const pad = (value: number) => String(value).padStart(2, "0");

/** The day in that month, or its last day when the month is shorter. `month` may run past 0 to 11. */
function onDay(year: number, month: number, day: number) {
    const first = new Date(Date.UTC(year, month, 1));
    const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    return `${first.getUTCFullYear()}-${pad(first.getUTCMonth() + 1)}-${pad(Math.min(day, last))}`;
}

const dayBefore = (day: string) => wallDay(new Date(wallNoon(day) - DAY_MS));

/** The year and the 0-based month of a "YYYY-MM-DD" day. */
export const yearMonth = (day: string) => [Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1] as const;

function scheduledDue(statementDay: number, paymentDay: number, year: number, month: number) {
    const sameMonth = onDay(year, month, paymentDay);
    return sameMonth > onDay(year, month, statementDay) ? sameMonth : onDay(year, month + 1, paymentDay);
}

function cycleClosing(statementDay: number, paymentDay: number, year: number, month: number): StatementCycle {
    const closedOn = onDay(year, month, statementDay);
    const scheduledDueOn = scheduledDue(statementDay, paymentDay, year, month);
    // A short month can put two statements on one payment day, so the day before the next one can be too early.
    const beforeNext = dayBefore(scheduledDue(statementDay, paymentDay, year, month + 1));
    return {
        closedOn,
        dueOn: scheduledDueOn,
        latestDueOn: beforeNext > scheduledDueOn ? beforeNext : scheduledDueOn,
        nextCloseOn: onDay(year, month + 1, statementDay),
        scheduledDueOn,
    };
}

const MOVED_DUE = /^(?<closedOn>\d{4}-\d{2}-\d{2})\/(?<dueOn>\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]))$/u;

/** The stored form of the day the bank set for one statement: its close, then that day. */
export const movedDue = (closedOn: string, dueOn: string) => `${closedOn}/${dueOn}`;

/**
 * The last closed statement. `moved` is a `movedDue`: it counts for the statement it names and no other, so later ones
 * go back to the payment day by themselves. A day past the next close keeps its statement here until then.
 */
export function statementCycle(
    statementDay: number,
    paymentDay: number,
    today: string,
    moved: string | null = null
): StatementCycle {
    const [year, month] = yearMonth(today);
    const latestMonth = onDay(year, month, statementDay) < today ? month : month - 1;
    const latest = cycleClosing(statementDay, paymentDay, year, latestMonth);
    const { closedOn, dueOn } = moved?.match(MOVED_DUE)?.groups ?? {};
    if (closedOn === undefined || dueOn === undefined || onDay(...yearMonth(dueOn), Number(dueOn.slice(8))) !== dueOn) {
        return latest;
    }
    const held = closedOn < latest.closedOn && today <= dueOn;
    const cycle = held ? cycleClosing(statementDay, paymentDay, year, latestMonth - 1) : latest;
    return cycle.closedOn === closedOn && dueOn > closedOn && dueOn <= cycle.latestDueOn ? { ...cycle, dueOn } : latest;
}

/** The first day the statement that closed on `closedOn` covers: the day after the close before it. */
export function statementOpenedOn(statementDay: number, closedOn: string) {
    const [year, month] = yearMonth(closedOn);
    return wallDay(new Date(wallNoon(onDay(year, month - 1, statementDay)) + DAY_MS));
}

export interface StatementPlan {
    /** Null when the purchase was deleted on its own: native then keeps it out of statements. */
    purchaseDay: string | null;
    rows: readonly { day: string; remaining: number }[];
}

/** What installments bought by the close still owe after the payment day, which this statement does not ask for. */
export const billedLater = (
    plans: readonly StatementPlan[],
    { closedOn, scheduledDueOn }: Pick<StatementCycle, "closedOn" | "scheduledDueOn">
) =>
    plans
        .filter((plan) => plan.purchaseDay !== null && plan.purchaseDay <= closedOn)
        .flatMap((plan) => plan.rows)
        .reduce((sum, each) => sum + (each.day > scheduledDueOn ? each.remaining : 0), 0);

export interface CardStatement {
    cycle: StatementCycle;
    /** Null when the card opened after the last close. */
    due: number | null;
    overdue: boolean;
    /** Charged since the last close, stated positive. */
    since: number;
}

/**
 * What a card still asks for, oldest first. `current` can be held past the next close by its moved day; `latest` is
 * the last one closed. A held one leaves once it is paid, and until then `latest` asks only for what it does not.
 */
export function openStatements<Statement extends { cycle: { closedOn: Date | string }; due: number | null }>(
    current: Statement,
    latest: Statement,
    decimals: number
): [Statement, ...Statement[]] {
    if (latest.cycle.closedOn <= current.cycle.closedOn) {
        return [current];
    }
    if (!current.due) {
        return [latest];
    }
    const due = latest.due === null ? null : roundMoney(Math.max(0, latest.due - current.due), decimals);
    return [current, { ...latest, due }];
}

interface StatementRow {
    currency: string;
    openedDay: string;
    paymentDay: number | null;
    statementDay: number | null;
    statementDue: string | null;
}

interface StatementFlows {
    flows: readonly { day: string; value: number }[];
    start: number;
}

/** What one statement asks for: the debt at its close, less what came in since and installments billed later. */
function statementOn(
    cycle: StatementCycle,
    row: StatementRow,
    { flows, start }: StatementFlows,
    today: string,
    plans: readonly StatementPlan[]
): CardStatement {
    const decimals = decimalsFor(row.currency);
    let atClose = start;
    let inSince = 0;
    let since = 0;
    for (const flow of flows) {
        if (flow.day <= cycle.closedOn) {
            atClose += flow.value;
        } else if (flow.value > 0) {
            inSince += flow.value;
        } else {
            since -= flow.value;
        }
    }
    const due =
        row.openedDay > cycle.closedOn
            ? null
            : roundMoney(Math.max(0, -atClose - billedLater(plans, cycle) - inSince), decimals) || 0;
    return {
        cycle,
        due,
        overdue: due !== null && due > 0 && cycle.dueOn < today,
        since: roundMoney(since, decimals),
    };
}

/** The statement the card shows. `flows` start at the close of the one `statementDue` names, when it holds one. */
export function cardStatement(
    row: StatementRow,
    books: StatementFlows,
    today: string,
    plans: readonly StatementPlan[]
): CardStatement | null {
    const { paymentDay, statementDay } = row;
    if (statementDay === null || paymentDay === null) {
        return null;
    }
    const closing = (moved: string | null) =>
        statementOn(statementCycle(statementDay, paymentDay, today, moved), row, books, today, plans);
    return openStatements(closing(row.statementDue), closing(null), decimalsFor(row.currency))[0];
}
