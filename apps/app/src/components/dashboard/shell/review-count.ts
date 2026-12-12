import { useContext } from "react";

import type { Ledger } from "@/lib/dashboard-series-ledger";

import { DashboardContext } from "./dashboard";

export function reviewIdsOf(ledger: Ledger) {
    const ids = new Set<string>();
    for (const row of ledger.books.transactions) {
        if (row.unreviewed && row.deletedAt === null && row.date <= ledger.now && !row.feeForId && !row.transferId) {
            ids.add(row.localId);
        }
    }
    return ids;
}

export function useReviewCount() {
    const ledger = useContext(DashboardContext)?.ledger;
    return ledger?.opening === null ? reviewIdsOf(ledger).size : null;
}
