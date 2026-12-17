import { createFileRoute } from "@tanstack/react-router";

import { CashFlowScreen } from "@/components/dashboard/insights/flow/screen";
import { cashFlowSearch, patched } from "@/components/dashboard/insights/flow/search";
import type { FlowPatch } from "@/components/dashboard/insights/flow/search";
import { pageHead } from "@/lib/route-title";

export const Route = createFileRoute("/_account/_app/insights/cash-flow")({
    head: pageHead("cashFlow"),
    component: CashFlowRoute,
    validateSearch: cashFlowSearch,
});

function CashFlowRoute() {
    const search = Route.useSearch();
    const navigate = Route.useNavigate();
    const patch = (next: FlowPatch) =>
        navigate({
            replace: true,
            resetScroll: false,
            search: (prev) => patched(prev, next),
            viewTransition: false,
        });
    return <CashFlowScreen onPatch={patch} selected={search.selected ?? null} />;
}
