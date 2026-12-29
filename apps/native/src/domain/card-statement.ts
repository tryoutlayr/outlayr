import { statementCycle as dayCycle, yearMonth } from "@outlayr/money/card-statement";
import type { StatementCycle as DayCycle } from "@outlayr/money/card-statement";
import { valueCell } from "@outlayr/money/currency-totals";
import type { RateTable } from "@outlayr/money/valuation";
import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import type { PlottedCell } from "./goal-balance-series";
import { localDayKey } from "./local-day";
import { roundToMinorUnits } from "./money";

export interface StatementDays {
    paymentDay: number;
    statementDay: number;
    /** A `movedDue` from `@outlayr/money/card-statement`. */
    statementDue?: string | null;
}

/** The shared cycle, each day at its start in the ledger's zone. */
export type StatementCycle = Record<keyof DayCycle, Date>;

export interface BilledLater {
    accountId: string;
    currency: string;
    purchasedOn: Date | null;
    rows: readonly { dueDate: Date; remaining: number }[];
}

function onDay(year: number, month: number, day: number, zone: LedgerZone): Date {
    const { at, parts } = zonedCalendar(zone);
    const last = parts(at(year, month + 1, 0).getTime()).date;
    return at(year, month, Math.min(day, last));
}

function closeOn(statementDay: number, nowMs: number, zone: LedgerZone): Date {
    const calendar = zonedCalendar(zone);
    const { year, month } = calendar.parts(nowMs);
    const thisMonth = onDay(year, month, statementDay, zone);
    return thisMonth.getTime() < calendar.startOfLocalDay(nowMs)
        ? thisMonth
        : onDay(year, month - 1, statementDay, zone);
}

export function statementCloseAfter(closedOn: Date, statementDay: number, zone = DEVICE_ZONE): Date {
    const { year, month } = zonedCalendar(zone).parts(closedOn.getTime());
    return onDay(year, month + 1, statementDay, zone);
}

/** The close only depends on `statementDay`, so a card without a payment day can still know it. */
export function nextStatementCloseOn(statementDay: number, nowMs: number, zone = DEVICE_ZONE): Date {
    return statementCloseAfter(closeOn(statementDay, nowMs, zone), statementDay, zone);
}

export function statementCycle(
    { paymentDay, statementDay, statementDue = null }: StatementDays,
    nowMs: number,
    zone = DEVICE_ZONE
): StatementCycle {
    const cycle = dayCycle(statementDay, paymentDay, localDayKey(nowMs, zone), statementDue);
    const { at } = zonedCalendar(zone);
    const dateOf = (day: string) => at(...yearMonth(day), Number(day.slice(8)));
    return {
        closedOn: dateOf(cycle.closedOn),
        dueOn: dateOf(cycle.dueOn),
        latestDueOn: dateOf(cycle.latestDueOn),
        nextCloseOn: dateOf(cycle.nextCloseOn),
        scheduledDueOn: dateOf(cycle.scheduledDueOn),
    };
}

/**
 * Whether a statement already bills this purchase's row: bought by the close and due by the scheduled day, on this
 * account and in this currency. `notYetBilled` counts the rest of a purchase made by the close, and the Upcoming
 * list drops cuotas it catches.
 */
export function billedInStatement(
    card: { accountId: string; currency: string },
    cycle: Pick<StatementCycle, "closedOn" | "scheduledDueOn">,
    purchase: { accountId: string; currency: string; purchasedOn: Date | null },
    dueDate: Date,
    zone = DEVICE_ZONE
): boolean {
    if (purchase.accountId !== card.accountId || purchase.currency !== card.currency) {
        return false;
    }
    if (purchase.purchasedOn === null) {
        return false;
    }
    const closeKey = localDayKey(cycle.closedOn.getTime(), zone);
    return (
        localDayKey(purchase.purchasedOn.getTime(), zone) <= closeKey &&
        localDayKey(dueDate.getTime(), zone) <= localDayKey(cycle.scheduledDueOn.getTime(), zone)
    );
}

export function notYetBilled(
    plans: readonly BilledLater[],
    card: { accountId: string; currency: string; cycle: StatementCycle },
    zone = DEVICE_ZONE
): number {
    const closeKey = localDayKey(card.cycle.closedOn.getTime(), zone);
    let total = 0;
    for (const plan of plans) {
        if (plan.purchasedOn === null || localDayKey(plan.purchasedOn.getTime(), zone) > closeKey) {
            continue;
        }
        for (const row of plan.rows) {
            if (!billedInStatement(card, card.cycle, plan, row.dueDate, zone)) {
                total += row.remaining;
            }
        }
    }
    return total;
}

export function statementBalance(
    account: { currency: string; initialBalance: number },
    cells: readonly PlottedCell[],
    rates: RateTable,
    closedOn: Date,
    billedLater: number,
    zone = DEVICE_ZONE
): number {
    const closeKey = localDayKey(closedOn.getTime(), zone);
    let atClose = account.initialBalance;
    let inSince = 0;
    for (const cell of cells) {
        const value = valueCell(cell, account.currency, rates);
        if (cell.plotDay <= closeKey) {
            atClose += cell.income ? value : -value;
        } else if (cell.income) {
            inSince += value;
        }
    }
    return roundToMinorUnits(Math.max(0, -atClose - billedLater - inSince), account.currency);
}
