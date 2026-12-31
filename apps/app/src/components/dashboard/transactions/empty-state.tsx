import type { ReactNode } from "react";
import type { useIntlayer } from "react-intlayer";

import { Button } from "@/components/ui/button";

import type { EmptyContent } from "../home/empty";
import type { PageQuery } from "./search";

type LedgerCopy = ReturnType<typeof useIntlayer<"dashboard-ledger">>;
type TransactionsCopy = ReturnType<typeof useIntlayer<"dashboard-transactions">>;
type ActionsCopy = ReturnType<typeof useIntlayer<"dashboard-transaction-actions">>;
type AddCopy = ReturnType<typeof useIntlayer<"dashboard">>["add"];
type ReviewDeskCopy = ReturnType<typeof useIntlayer<"dashboard-review-desk">>;

export interface EmptyStateInput {
    actions: ActionsCopy;
    add: AddCopy;
    allReview: () => void;
    allReviewCount: number;
    locale: string;
    batchMissing: boolean;
    clearFilters: () => void;
    dayLabel: (day: string) => string;
    filtered: boolean;
    fresh: boolean;
    latestDay: string | null;
    latestMonthLabel: string | null;
    legacy: TransactionsCopy;
    onAdd: () => void;
    onAddIncome: () => void;
    onAll: () => void;
    onBackToMonth: () => void;
    onClearSearch: () => void;
    onSearchAll: () => void;
    periodLabel: string;
    query: PageQuery;
    reviewDesk: ReviewDeskCopy;
    reviewing: boolean;
    transfers: boolean;
    words: LedgerCopy;
}

const CLEAR_FILTERS =
    "max-md:bg-primary max-md:text-primary-foreground max-md:hover:bg-primary/90 max-md:border-transparent";

function clearButton(label: ReactNode, onClick: () => void) {
    return (
        <Button className={CLEAR_FILTERS} onClick={onClick} size="default" type="button" variant="outline">
            {label}
        </Button>
    );
}

/** What the ledger shows when it has no row for this tab, its filters, or an import that no longer exists. */
export function emptyOf({
    actions,
    add,
    allReview,
    allReviewCount,
    batchMissing,
    clearFilters,
    dayLabel,
    filtered,
    fresh,
    latestDay,
    latestMonthLabel,
    legacy,
    locale,
    onAdd,
    onAddIncome,
    onAll,
    onBackToMonth,
    onClearSearch,
    onSearchAll,
    periodLabel,
    query,
    reviewDesk,
    reviewing,
    transfers,
    words,
}: EmptyStateInput): EmptyContent {
    if (batchMissing) {
        return {
            action: clearButton(legacy.clearFilters, clearFilters),
            body: legacy.empty.batchLine,
            title: actions.batchMissing,
        };
    }
    if (filtered) {
        return {
            action: (
                <>
                    {clearButton(legacy.clearFilters, clearFilters)}
                    {query.q.trim() === "" ? null : (
                        <Button onClick={onClearSearch} size="default" type="button" variant="ghost">
                            {legacy.noMatch.clear}
                        </Button>
                    )}
                    {reviewing && allReviewCount > 0 ? (
                        <Button onClick={allReview} size="default" type="button" variant="outline">
                            {actions.allReview}{" "}
                            <span className="font-mono tabular-nums">{allReviewCount.toLocaleString(locale)}</span>
                        </Button>
                    ) : null}
                </>
            ),
            body: words.empty.noResultsLine,
            title: legacy.noMatch.filters,
        };
    }
    if (query.q.trim() !== "") {
        return {
            action: (
                <>
                    <Button onClick={onClearSearch} size="default" type="button" variant="outline">
                        {legacy.noMatch.clear}
                    </Button>
                    <Button onClick={onSearchAll} size="default" type="button" variant="outline">
                        {legacy.noMatch.searchAll}
                    </Button>
                </>
            ),
            body: legacy.noMatch.line,
            title: legacy.noMatch.query({ query: query.q.trim() }),
        };
    }
    if (fresh) {
        return {
            action: (
                <Button variant="ghost" onClick={onAdd} size="default" type="button">
                    {transfers ? words.page.newTransfer : add.entry}
                </Button>
            ),
            body: legacy.empty.line,
            title: legacy.empty.title,
        };
    }
    if (reviewing) {
        return {
            action: (
                <>
                    <Button onClick={onAll} size="default" type="button" variant="outline">
                        {reviewDesk.done.back}
                    </Button>
                    {allReviewCount > 0 ? (
                        <Button variant="ghost" onClick={allReview} size="default" type="button">
                            {actions.allReview}{" "}
                            <span className="font-mono tabular-nums">{allReviewCount.toLocaleString(locale)}</span>
                        </Button>
                    ) : null}
                </>
            ),
            body: words.empty.reviewLine,
            title: words.empty.reviewTitle,
        };
    }
    if (query.tab === "uncategorized") {
        return {
            action: (
                <Button onClick={onAll} size="default" type="button" variant="outline">
                    {reviewDesk.done.back}
                </Button>
            ),
            body: legacy.empty.uncategorizedLine,
            title: legacy.empty.uncategorizedTitle,
        };
    }
    if (transfers) {
        return {
            action: (
                <Button onClick={onAdd} size="default" type="button" variant="outline">
                    {words.page.newTransfer}
                </Button>
            ),
            body: legacy.empty.transfersLine,
            title: legacy.empty.transfersTitle({ period: periodLabel }),
        };
    }
    if (query.tab === "expenses") {
        return {
            action: (
                <Button onClick={onAdd} size="default" type="button" variant="outline">
                    {add.entry}
                </Button>
            ),
            body: legacy.empty.expensesLine,
            title: legacy.empty.expensesTitle({ period: periodLabel }),
        };
    }
    if (query.tab === "income") {
        return {
            action: (
                <Button onClick={onAddIncome} size="default" type="button" variant="outline">
                    {add.entry}
                </Button>
            ),
            body: legacy.empty.incomeLine,
            title: legacy.empty.incomeTitle({ period: periodLabel }),
        };
    }
    if (latestDay !== null && latestMonthLabel !== null) {
        return {
            action: (
                <Button onClick={onBackToMonth} size="default" type="button" variant="outline">
                    {legacy.empty.backTo({ month: latestMonthLabel })}
                </Button>
            ),
            body: legacy.empty.latest({ day: dayLabel(latestDay) }),
            title: legacy.empty.allTitle({ period: periodLabel }),
        };
    }
    return {
        action: (
            <Button onClick={onAdd} size="default" type="button" variant="outline">
                {add.entry}
            </Button>
        ),
        body: legacy.empty.line,
        title: legacy.empty.allTitle({ period: periodLabel }),
    };
}
