import type { Database } from "@/db/client";
import {
    installmentAllocations,
    installmentPlans,
    installments,
    outsidePayments,
    transactions,
    transfers,
} from "@/db/schema";

import {
    allocationTransfersQuery,
    assemblePlans,
    liveInstallmentAllocationsQuery,
    liveInstallmentsQuery,
    liveOutsidePaymentsQuery,
    livePlansQuery,
    planFeesQuery,
    planPaymentsQuery,
    planPurchasesQuery,
} from "./installments-core";
import type { PlanWithStanding } from "./installments-core";
import { useLedgerZone } from "./ledger-zone";
import { useLiveQuery } from "./live-query";
import { usePendingDeletes } from "./use-deferred-delete";

// `nowMs` is the screen's `useNow()` reading: overdue is measured against the day, and a result keyed on the data
// alone would keep yesterday's verdict past midnight.
// `settledOnly` leaves out payments dated ahead, which otherwise mark their installment paid before the money leaves.
export function useInstallmentPlans(
    db: Database,
    nowMs: number,
    accountId?: string,
    settledOnly = false
): PlanWithStanding[] {
    const settledMs = settledOnly ? nowMs : null;
    const settledBy = settledMs === null ? undefined : new Date(settledMs);
    const zone = useLedgerZone(db);
    const pending = usePendingDeletes();
    const plans = useLiveQuery(installmentPlans, () => livePlansQuery(db, accountId, pending), [accountId, pending]);
    const rows = useLiveQuery(installments, () => liveInstallmentsQuery(db));
    const payments = useLiveQuery(transfers, () => planPaymentsQuery(db, pending, settledBy), [pending, settledMs]);
    const allocationTransfers = useLiveQuery(transfers, () => allocationTransfersQuery(db, undefined, settledBy), [
        settledMs,
    ]);
    const allocations = useLiveQuery(installmentAllocations, () => liveInstallmentAllocationsQuery(db));
    const outside = useLiveQuery(outsidePayments, () => liveOutsidePaymentsQuery(db));
    const purchases = useLiveQuery(transactions, () => planPurchasesQuery(db));
    const fees = useLiveQuery(transactions, () => planFeesQuery(db));
    return assemblePlans(
        {
            allocationTransfers,
            allocations,
            fees,
            installments: rows,
            outside,
            payments,
            plans,
            purchases,
        },
        new Date(nowMs),
        zone
    );
}
