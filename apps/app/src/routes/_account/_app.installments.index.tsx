import { createFileRoute, useNavigate } from "@tanstack/react-router";

import { InstallmentsScreen } from "@/components/dashboard/installments/installments-screen";
import { InstallmentsLoadError } from "@/components/dashboard/installments/load-error";
import { installmentsSearch, patched } from "@/components/dashboard/installments/search";
import type { InstallmentsPatch } from "@/components/dashboard/installments/search";
import { InstallmentsListSkeleton } from "@/components/dashboard/installments/skeleton";
import { pageHead } from "@/lib/route-title";

export const Route = createFileRoute("/_account/_app/installments/")({
    component: Installments,
    errorComponent: InstallmentsError,
    head: pageHead("installments"),
    pendingComponent: InstallmentsListSkeleton,
    pendingMinMs: 0,
    pendingMs: 0,
    validateSearch: installmentsSearch,
});

function Installments() {
    const search = Route.useSearch();
    const navigate = useNavigate();
    const setSearch = (patch: InstallmentsPatch, options?: { replace?: boolean }) =>
        navigate({ replace: options?.replace, resetScroll: false, search: (prev) => patched(prev, patch), to: "." });
    return <InstallmentsScreen search={search} setSearch={setSearch} />;
}

function InstallmentsError() {
    return <InstallmentsLoadError />;
}
