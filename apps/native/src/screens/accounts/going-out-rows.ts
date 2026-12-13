import type { DebtsScreenOverview, useDebtsOverview } from "@/data/debts";

import { withoutInstallmentApps } from "./installment-rows";

type DebtListRow = DebtsScreenOverview["youOwe"][number];

/** Nearest installment due or payoff target first; rows with neither fall back to the largest amount. */
export function goingOutRows(debts: ReturnType<typeof useDebtsOverview>): DebtListRow[] {
    const dueTime = (item: DebtListRow): number | null => {
        const installments = debts.installments.get(item.account.id);
        if (installments !== undefined) {
            return installments.next.row.dueDate.getTime();
        }
        const line = debts.payoff.get(item.account.id);
        return line !== undefined && line.endedOn === null ? line.targetDate.getTime() : null;
    };
    const rows = [
        ...withoutInstallmentApps(
            debts.youOwe.filter((item) => item.kind === "liability"),
            debts.installments
        ),
        ...debts.youOwe.filter((item) => item.kind === "person"),
    ];
    return rows.sort((left, right) => {
        const a = dueTime(left);
        const b = dueTime(right);
        if (a !== null && b !== null) {
            return a - b || right.amount - left.amount;
        }
        if (a !== null) {
            return -1;
        }
        if (b !== null) {
            return 1;
        }
        return right.amount - left.amount;
    });
}

const sumAmounts = (rows: readonly DebtListRow[], part: (amount: number) => number) =>
    rows.reduce((sum, row) => sum + part(row.amount), 0);

/** What the section lists, so an installment app counted under Installments is left out of its header. */
export function goingOutTotal(rows: readonly DebtListRow[]): number {
    return sumAmounts(rows, (amount) => Math.max(amount, 0));
}

export function comingBackTotal(rows: readonly DebtListRow[]): number {
    return sumAmounts(rows, (amount) => amount);
}
