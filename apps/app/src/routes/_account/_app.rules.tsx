import { createFileRoute, useNavigate } from "@tanstack/react-router";

import { LiveRules } from "@/components/dashboard/rules/rules-screen";
import { patched, rulesSearch } from "@/components/dashboard/rules/search";
import type { RulesPatch } from "@/components/dashboard/rules/search";
import { pageHead } from "@/lib/route-title";

export const Route = createFileRoute("/_account/_app/rules")({
    head: pageHead("rules"),
    component: Rules,
    validateSearch: rulesSearch,
});

function Rules() {
    const search = Route.useSearch();
    const navigate = useNavigate();
    const setSearch = (patch: RulesPatch, options?: { replace?: boolean }) =>
        navigate({ replace: options?.replace, resetScroll: false, search: (prev) => patched(prev, patch), to: "." });
    return <LiveRules search={search} setSearch={setSearch} />;
}
