import { createFileRoute } from "@tanstack/react-router";

import { DebtDetail } from "@/components/dashboard/debts/debt-detail";
import { DebtsPending } from "@/components/dashboard/debts/debts-pending";
import { DebtsLoadError } from "@/components/dashboard/debts/debts-screen";
import { pageHead } from "@/lib/route-title";

export const Route = createFileRoute("/_account/_app/debts/$accountId")({
    component: Detail,
    errorComponent: DebtsError,
    head: pageHead("debt"),
    pendingComponent: DebtsPending,
    pendingMinMs: 0,
    pendingMs: 0,
});

function Detail() {
    const { accountId } = Route.useParams();
    return <DebtDetail accountId={accountId} />;
}

function DebtsError() {
    return <DebtsLoadError />;
}
