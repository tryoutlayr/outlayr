import { openStatements } from "@outlayr/money/card-statement";
import { decimalsFor } from "@outlayr/money/currency";
import type { RateTable } from "@outlayr/money/valuation";
import { DEVICE_ZONE } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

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

type StatementAccount = Pick<
    Account,
    "currency" | "id" | "initialBalance" | "initialBalanceDate" | "paymentDay" | "statementDay" | "statementDue"
>;

function statementOn(
    cycle: StatementCycle,
    account: StatementAccount,
    cells: readonly PlottedCell[],
    rates: RateTable,
    plans: readonly PlanWithStanding[],
    zone: LedgerZone
): CardStatement {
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
    return { cycle, due: statementBalance(account, cells, rates, cycle.closedOn, later, zone) };
}

/** Every statement the card still asks for, oldest first: two while a moved due day holds one past the next close. */
export function cardStatements(
    account: StatementAccount,
    cells: readonly PlottedCell[],
    rates: RateTable,
    plans: readonly PlanWithStanding[],
    nowMs: number,
    zone = DEVICE_ZONE
): CardStatement[] {
    const { paymentDay, statementDay } = account;
    if (paymentDay === null || statementDay === null) {
        return [];
    }
    const closing = (statementDue: string | null) => {
        const cycle = statementCycle({ paymentDay, statementDay, statementDue }, nowMs, zone);
        return statementOn(cycle, account, cells, rates, plans, zone);
    };
    return openStatements(closing(account.statementDue), closing(null), decimalsFor(account.currency));
}

/** The one the card's own screens show. */
export const cardStatement = (...args: Parameters<typeof cardStatements>): CardStatement | null =>
    cardStatements(...args)[0] ?? null;
