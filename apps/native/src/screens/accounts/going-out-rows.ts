import type { DebtsScreenOverview, useDebtsOverview } from "@/data/debts";

import { withoutEmptyInstallmentApps } from "./installment-rows";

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
        ...withoutEmptyInstallmentApps(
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

export function comingBackTotal(rows: readonly DebtListRow[]): number {
    return rows.reduce((sum, row) => sum + row.amount, 0);
}
