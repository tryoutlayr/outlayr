import { carriedSince, effectiveLimit, rolloverCarry } from "./budget-rollover";
import { lastMsBefore } from "./budget-spent";
import { advanceBudgetWindow, BUDGET_TYPE, windowEndMs } from "./budget-window";
import { decimalsFor } from "./currency";
import { fromWall, wall, wallDay, wallStart } from "./ledger-zone";
import type { OffsetAt } from "./ledger-zone";
import { roundMoney } from "./round";
import { limitIn } from "./valuation";
import type { RateTable } from "./valuation";

const BUDGET_PERIODS = new Map<number, string>(Object.entries(BUDGET_TYPE).map(([name, code]) => [code, name]));

export interface StoredBudget {
    amount: number;
    amountUsd: number | null;
    currency: string | null;
    dateCreated: number | null;
    rollover: boolean;
    startDate: number | null;
    type: number;
}

interface BudgetClock {
    currency: string;
    now: Date;
    offsetAt: OffsetAt;
    rates: RateTable;
}

export function budgetStanding(
    budget: StoredBudget,
    carries: boolean,
    spentThrough: (start: Date, last: Date) => number,
    leavesOut: (start: Date, last: Date) => boolean,
    clock: BudgetClock,
    /** Wall time, like `now`: a skipped midnight has no instant to come back from. */
    opening = budget.startDate === null ? clock.now : wallStart(budget.startDate, clock.offsetAt)
) {
    const window = advanceBudgetWindow(opening, budget.type, clock.now, true);
    const last = new Date(windowEndMs(window, clock.now.getTime()));
    const spent = spentThrough(window.start, last);
    const valued = limitIn(
        budget,
        new Date(fromWall(window.start.getTime(), clock.offsetAt)),
        clock.currency,
        clock.rates
    );
    const limit = valued ?? 0;
    const anchor =
        budget.dateCreated === null ? window.start : wall(budget.dateCreated, clock.offsetAt(budget.dateCreated));
    const walk = { anchor, current: window, type: budget.type, wall: true };
    const carry =
        carries && valued !== null
            ? rolloverCarry({
                  ...walk,
                  limit,
                  spentIn: (start, end) => spentThrough(start, lastMsBefore(end)),
              }).credit
            : 0;
    const amount = effectiveLimit(limit, carry);
    // Asked even when the limit has no rate: `leavesOut` is also how a caller learns which entries are missing.
    const partial = leavesOut(carries && valued !== null ? carriedSince(walk) : window.start, last);
    const decimals = decimalsFor(clock.currency);
    return {
        carryOver: roundMoney(carry, decimals),
        effectiveLimit: roundMoney(amount, decimals),
        /** False when a rate is missing: spending is left out, or `limit` can't convert, reads 0 and is never over. */
        exact: valued !== null && !partial,
        from: wallDay(window.start),
        limit: roundMoney(limit, decimals),
        overBudget: valued !== null && spent > amount,
        period: BUDGET_PERIODS.get(budget.type) ?? null,
        remaining: valued === null ? 0 : roundMoney(amount - spent, decimals),
        rollover: budget.rollover,
        spent: roundMoney(spent, decimals),
        to: wallDay(new Date(window.end.getTime() - 1)),
    };
}
