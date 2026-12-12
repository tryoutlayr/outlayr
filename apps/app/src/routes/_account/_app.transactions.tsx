import { createFileRoute, useHydrated, useNavigate } from "@tanstack/react-router";
import { Toast } from "panelui-web/toast";

import { TransactionsScreen } from "@/components/dashboard/transactions/screen";
import { patched, transactionsSearch } from "@/components/dashboard/transactions/search";
import type { SearchPatch } from "@/components/dashboard/transactions/search";
import { TransactionsPending } from "@/components/dashboard/transactions/transactions-pending";
import { deleteToasts } from "@/components/dashboard/transactions/use-delete";
import { pageHead } from "@/lib/route-title";

export const Route = createFileRoute("/_account/_app/transactions")({
    head: pageHead("transactions"),
    component: Transactions,
    validateSearch: transactionsSearch,
});

function Transactions() {
    const search = Route.useSearch();
    const hydrated = useHydrated();
    const navigate = useNavigate();
    const setSearch = (patch: SearchPatch, options?: { replace?: boolean }) =>
        navigate({ replace: options?.replace, resetScroll: false, search: (prev) => patched(prev, patch), to: "." });
    return (
        <Toast.Provider position="bottom-center" toastManager={deleteToasts}>
            {search.batch !== undefined && !hydrated ? (
                <TransactionsPending />
            ) : (
                <TransactionsScreen search={search} setSearch={setSearch} />
            )}
        </Toast.Provider>
    );
}
