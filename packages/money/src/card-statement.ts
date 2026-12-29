import { decimalsFor } from "./currency";
import { DAY_MS, wallDay, wallNoon } from "./ledger-zone";
import { roundMoney } from "./round";

/** Every day is a "YYYY-MM-DD" in the ledger's zone. */
export interface StatementCycle {
    closedOn: string;
    dueOn: string;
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

/** The year and the 0-based month of a "YYYY-MM-DD" day. */
export const yearMonth = (day: string) => [Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1] as const;

/**
 * `exactDueOn` is the day the bank set for one statement. It counts only from that statement's close to the next one,
 * so it needs no reference to the statement and later ones go back to the payment day by themselves.
 */
export function statementCycle(
    statementDay: number,
    paymentDay: number,
    today: string,
    exactDueOn: string | null = null
): StatementCycle {
    const [year, month] = yearMonth(today);
    const thisMonth = onDay(year, month, statementDay);
    const closedOn = thisMonth < today ? thisMonth : onDay(year, month - 1, statementDay);
    const [closeYear, closeMonth] = yearMonth(closedOn);
    const nextCloseOn = onDay(closeYear, closeMonth + 1, statementDay);
    const sameMonth = onDay(closeYear, closeMonth, paymentDay);
    const scheduledDueOn = sameMonth > closedOn ? sameMonth : onDay(closeYear, closeMonth + 1, paymentDay);
    const applies = exactDueOn !== null && exactDueOn > closedOn && exactDueOn <= nextCloseOn;
    return { closedOn, dueOn: applies ? exactDueOn : scheduledDueOn, nextCloseOn, scheduledDueOn };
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

/** What the last statement asks for: the debt at the close, less what came in since and installments billed later. */
export function cardStatement(
    row: {
        currency: string;
        openedDay: string;
        paymentDay: number | null;
        statementDay: number | null;
        statementDueOn: string | null;
    },
    { flows, start }: { flows: readonly { day: string; value: number }[]; start: number },
    today: string,
    plans: readonly StatementPlan[]
): CardStatement | null {
    if (row.statementDay === null || row.paymentDay === null) {
        return null;
    }
    const cycle = statementCycle(row.statementDay, row.paymentDay, today, row.statementDueOn);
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
