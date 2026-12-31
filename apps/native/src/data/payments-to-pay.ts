import type { Database } from "@/db/client";

import { goesWithPendingDelete } from "./card-fees-core";
import { useLedgerZone } from "./ledger-zone";
import { useUpcomingTransactions } from "./log-filtered";
import { usePaymentDues } from "./payment-dues";
import { upcomingMonth, valueEntries } from "./upcoming-month";
import { useDeferredDelete } from "./use-deferred-delete";
import { useValuation } from "./use-valuation";

/** How many payments the Upcoming page lists for the rest of this month: charges and dues, not income or transfers. */
export function usePaymentsToPay(db: Database, nowMs: number): number {
    const zone = useLedgerZone(db);
    const { displayCurrency: currency, rates } = useValuation(db);
    const scheduled = useUpcomingTransactions(db, nowMs, false);
    const dues = usePaymentDues(db, nowMs);
    const { pendingId } = useDeferredDelete("row");
    const transactions = scheduled.rows.filter((row) => !goesWithPendingDelete(row, pendingId));
    const { entries } = upcomingMonth({
        currency,
        dues,
        now: new Date(nowMs),
        offset: 0,
        paid: [],
        rates,
        transactions,
        zone,
    });
    return valueEntries(entries, currency, rates, zone).filter(
        (entry) => entry.kind === "due" || (!entry.transaction.income && entry.transaction.transferId === null)
    ).length;
}
