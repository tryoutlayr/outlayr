import type { RateTable } from "@outlayr/money/valuation";
import { DEVICE_ZONE } from "@outlayr/money/zoned-calendar";

import { notYetBilled, statementBalance, statementCycle } from "@/domain/card-statement";
import type { StatementCycle } from "@/domain/card-statement";
import type { PlottedCell } from "@/domain/goal-balance-series";
import { localDayKey } from "@/domain/local-day";

import type { Account } from "./accounts-core";
import type { PlanWithStanding } from "./installments-core";

export interface CardStatement {
    cycle: StatementCycle;
    due: number | null;
}

export function cardStatement(
    account: Pick<
        Account,
        "currency" | "id" | "initialBalance" | "initialBalanceDate" | "paymentDay" | "statementDay" | "statementDue"
    >,
    cells: readonly PlottedCell[],
    rates: RateTable,
    plans: readonly PlanWithStanding[],
    nowMs: number,
    zone = DEVICE_ZONE
): CardStatement | null {
    const { paymentDay, statementDay, statementDue } = account;
    if (paymentDay === null || statementDay === null) {
        return null;
    }
    const cycle = statementCycle({ paymentDay, statementDay, statementDue }, nowMs, zone);
    if (localDayKey(account.initialBalanceDate.getTime(), zone) > localDayKey(cycle.closedOn.getTime(), zone)) {
        return { cycle, due: null };
    }
    const later = notYetBilled(
        plans
            .filter(({ plan }) => plan.currency === account.currency)
            .map(({ plan, purchase, standing }) => ({
                accountId: plan.accountId,
                currency: plan.currency,
                purchasedOn: purchase?.date ?? null,
                rows: standing.rows.map((row) => ({ dueDate: row.row.dueDate, remaining: row.remaining })),
            })),
        { accountId: account.id, currency: account.currency, cycle },
        zone
    );
    const due = statementBalance(account, cells, rates, cycle.closedOn, later, zone);
    // A statement held past the next close has nothing left to wait for once it is paid.
    const next =
        due === 0 && statementDue !== null
            ? cardStatement({ ...account, statementDue: null }, cells, rates, plans, nowMs, zone)
            : null;
    return next !== null && next.cycle.closedOn > cycle.closedOn ? next : { cycle, due };
}
