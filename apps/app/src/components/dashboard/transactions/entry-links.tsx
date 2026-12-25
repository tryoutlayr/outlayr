import { Link } from "@tanstack/react-router";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import type { Ledger } from "@/lib/dashboard-series-ledger";

import { installmentTags } from "./model";

/** The live plan an entry belongs to, as one of its charges or as the purchase it pays off. */
export function planOf(ledger: Ledger, rowId: string, installmentId: string | null | undefined) {
    const charged = installmentId
        ? ledger.books.installments.find((row) => row.localId === installmentId)?.planId
        : undefined;
    const live = (id: string | undefined) =>
        ledger.books.installmentPlans.find((plan) => plan.deletedAt === null && plan.localId === id)?.localId;
    return (
        live(charged) ??
        ledger.books.installmentPlans.find((plan) => plan.deletedAt === null && plan.transactionId === rowId)?.localId
    );
}

export function RecurringLine({ id }: { id: string }) {
    const { drawer } = useIntlayer("dashboard-ledger");
    return (
        <Link
            className="text-app-tint text-app-label hover:underline"
            search={{ item: id, tab: "all" }}
            to="/recurring"
        >
            {drawer.openRecurring}
        </Link>
    );
}

/** `plannedOnly` leaves out an entry outside any plan, where the read view says it has none. */
export function InstallmentLine({
    installmentId,
    plannedOnly = false,
    rowId,
}: {
    installmentId: string | null | undefined;
    plannedOnly?: boolean;
    rowId: string;
}) {
    const { ledger } = useDashboard();
    const { detail, installmentOf } = useIntlayer("dashboard-transactions");
    const { drawer } = useIntlayer("dashboard-ledger");
    const planId = planOf(ledger, rowId, installmentId);
    const tag = installmentId ? installmentTags(ledger.books).get(installmentId) : undefined;
    if (plannedOnly && !planId) {
        return null;
    }
    return (
        <span className="text-app-label inline-flex flex-wrap items-center gap-x-2">
            <span className="text-muted-foreground">{detail.installments}</span>
            {tag ? (
                <span className="text-muted-foreground font-mono tabular-nums">
                    {installmentOf({ at: String(tag.at), of: String(tag.of) })}
                </span>
            ) : null}
            {!tag && !planId ? <span className="text-muted-foreground">{detail.off}</span> : null}
            {planId ? (
                <Link
                    className="text-app-tint font-medium hover:underline"
                    params={{ planId }}
                    to="/installments/$planId"
                >
                    {drawer.openPlan}
                </Link>
            ) : null}
        </span>
    );
}
