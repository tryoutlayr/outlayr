import { restate } from "@outlayr/money/account-overview";
import { utcDateString } from "@outlayr/money/dates";
import type { InstallmentStanding } from "@outlayr/money/installments";
import type { RateTable } from "@outlayr/money/valuation";
import { DEVICE_ZONE } from "@outlayr/money/zoned-calendar";

import { addLocalDays } from "@/domain/local-day";
import { minorUnitsFor, roundToMinorUnits } from "@/domain/money";

import { upcomingInstallments } from "./installments-core";
import type { InstallmentRow, PlanWithStanding, UpcomingInstallment } from "./installments-core";

export const DUE_WINDOW_DAYS = 14;

export interface DueWindow {
    count: number;
    exact: boolean;
    next: UpcomingInstallment;
    /** In the display currency. */
    total: number;
}

// Each cuota counts what its payments haven't covered, valued at today's rate like the Debts totals. `rates` has to
// carry each order's currency.
export function dueWindow(
    plans: readonly PlanWithStanding[],
    nowMs: number,
    displayCurrency: string,
    rates: RateTable,
    zone = DEVICE_ZONE
): DueWindow | null {
    const due = upcomingInstallments(plans, new Date(addLocalDays(nowMs, DUE_WINDOW_DAYS, zone)), zone);
    const [next] = due;
    if (next === undefined) {
        return null;
    }
    const dateKey = utcDateString(nowMs);
    let total = 0;
    let exact = true;
    for (const { currency, standing } of due) {
        const valued = restate(standing.remaining, currency, displayCurrency, dateKey, rates);
        total += valued.value;
        exact &&= valued.exact;
    }
    return { count: due.length, exact, next, total: roundToMinorUnits(total, displayCurrency) };
}

export interface AccountInstallments {
    next: InstallmentStanding<InstallmentRow>;
    open: PlanWithStanding[];
}

export interface PlanBalance {
    exact: boolean;
    /** What it owes beyond its open plans, in its own currency. Negative when it owes less, 0 when they agree. */
    gap: number;
    /** What it owes in its own currency. */
    owed: number;
}

/** Only an installment app owes just its plans: a card's balance normally holds things no plan covers. */
export function planGap({
    currency,
    exact,
    installmentApp,
    owed,
    remaining,
}: {
    currency: string;
    exact: boolean;
    installmentApp: boolean;
    owed: number;
    /** What each open plan has left. */
    remaining: readonly number[];
}): number {
    if (!installmentApp || !exact || remaining.length === 0) {
        return 0;
    }
    const scale = 10 ** minorUnitsFor(currency);
    const gap = remaining.reduce((left, amount) => left - Math.round(amount * scale), Math.round(owed * scale));
    // Each plan's price can round once on conversion, so one minor unit per plan is noise.
    return Math.abs(gap) <= remaining.length ? 0 : gap / scale;
}

export function installmentsByAccount(plans: readonly PlanWithStanding[]): Map<string, AccountInstallments> {
    const byAccount = new Map<string, AccountInstallments>();
    for (const entry of plans) {
        const { next } = entry.standing;
        if (next === null) {
            continue;
        }
        const current = byAccount.get(entry.plan.accountId);
        if (current === undefined) {
            byAccount.set(entry.plan.accountId, { next, open: [entry] });
            continue;
        }
        current.open.push(entry);
        if (next.row.dueDate.getTime() < current.next.row.dueDate.getTime()) {
            current.next = next;
        }
    }
    return byAccount;
}
