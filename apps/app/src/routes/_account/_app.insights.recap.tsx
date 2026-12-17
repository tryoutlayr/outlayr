import { createFileRoute } from "@tanstack/react-router";

import { RecapScreen } from "@/components/dashboard/insights/recap/screen";
import { offerAsked, patched, recapSearch } from "@/components/dashboard/insights/recap/search";
import type { RecapPatch } from "@/components/dashboard/insights/recap/search";
import { pageHead } from "@/lib/route-title";

export const Route = createFileRoute("/_account/_app/insights/recap")({
    head: pageHead("recap"),
    component: Recap,
    validateSearch: recapSearch,
});

function Recap() {
    const search = Route.useSearch();
    const navigate = Route.useNavigate();
    const patch = (next: RecapPatch) =>
        navigate({
            replace: true,
            resetScroll: false,
            search: (prev) => patched(prev, next),
            viewTransition: false,
        });
    return <RecapScreen offer={offerAsked(search)} onPatch={patch} selected={search.selected ?? null} />;
}
