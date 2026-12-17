import type { Tab } from "@/components/dashboard/transactions/options";
import { merchantParam } from "@/components/dashboard/transactions/search";
import type { Period } from "@/lib/dashboard-series-period";

export interface SpanLink {
    from: string;
    to: string;
}

/** The Transactions range an Insights span covers, clipped at today like every Insights figure. */
export const spanLinkOf = (span: Period, today: string): SpanLink => ({
    from: span.from,
    to: today < span.to ? today : span.to,
});

export interface TransactionsLinkScope extends SpanLink {
    accounts: readonly string[];
    category?: string | null;
    merchants?: readonly string[] | null;
    tags?: string | null;
    type: Tab;
}

export interface TransactionsLinkSearch extends SpanLink {
    accounts?: string;
    category?: string;
    merchant?: string;
    tags?: string;
    type: Tab;
}

/** The Transactions link for an Insights selection: its own dates and filters, not the dashboard month. */
export function transactionsSearchOf(scope: TransactionsLinkScope): TransactionsLinkSearch {
    const search: TransactionsLinkSearch = { from: scope.from, to: scope.to, type: scope.type };
    if (scope.accounts.length > 0) {
        search.accounts = scope.accounts.join(",");
    }
    if (scope.category !== null && scope.category !== undefined && scope.category !== "") {
        search.category = scope.category;
    }
    const merchants = (scope.merchants ?? []).filter((name) => name !== "");
    if (merchants.length > 0) {
        const merchant = merchantParam(merchants);
        if (merchant !== null) {
            search.merchant = merchant;
        }
    }
    if (scope.tags !== null && scope.tags !== undefined && scope.tags !== "") {
        search.tags = scope.tags;
    }
    return search;
}
