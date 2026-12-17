import { Link } from "@tanstack/react-router";
import { useContext } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { LedgerSettingsContext } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";
import { useViewport } from "@/lib/viewport";

import { useInsightsFormat } from "../format";
import { onwardSearch } from "../parts";
import { useCategoryColors } from "../shell/colors";
import { HeadlineFigure } from "../shell/headline";
import type { Daybook } from "./days";
import { useCategoryLabel } from "./format";

function CategoryDot({ color }: { color: string }) {
    return <span aria-hidden className="inline-block size-[9px] shrink-0 rounded-full" style={{ background: color }} />;
}

export function LegendAndFooter({ book }: { book: Daybook }) {
    const { ledger } = useDashboard();
    const copy = useIntlayer("dashboard-insights-overview").calendar;
    const fmt = useInsightsFormat(ledger);
    const categoryName = useCategoryLabel();
    const categoryColor = useCategoryColors();
    const phone = useViewport({ below: 48 });
    const { incomeTracking } = useContext(LedgerSettingsContext);
    const incomeName =
        book.topIncome === null ? copy.income.value : categoryName(book.topIncome.categoryId) || copy.income.value;
    let legend: ReactNode = null;
    if (book.categories.length > 0) {
        legend = phone ? (
            <div className="text-app-label flex flex-wrap gap-x-3.25 gap-y-1.25 py-2.5">
                {book.categories.map((category) => (
                    <span className="inline-flex items-center gap-1.5" key={category.id}>
                        <CategoryDot color={categoryColor(category.id)} />
                        <span>{categoryName(category.id)}</span>
                    </span>
                ))}
            </div>
        ) : (
            <div className="text-app-label grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-3 gap-y-2 py-4">
                {book.categories.map((category) => (
                    <span className="inline-flex min-w-0 items-center gap-1.5" key={category.id}>
                        <CategoryDot color={categoryColor(category.id)} />
                        <span className="min-w-0 truncate">{categoryName(category.id)}</span>
                        <span className="shrink-0 font-mono font-medium whitespace-nowrap tabular-nums">
                            {fmt.amount(category.amount)}
                        </span>
                    </span>
                ))}
            </div>
        );
    }

    return (
        <>
            {legend}
            <div className="border-app-rule text-app-label flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t py-2">
                <span className="inline-flex min-w-0 flex-wrap items-baseline gap-x-1 gap-y-0.5">
                    {incomeTracking && book.income > 0 ? (
                        <>
                            <span>{incomeName}</span>
                            <HeadlineFigure>{fmt.amount(book.income)}</HeadlineFigure>
                            <span className="text-muted-foreground">{copy.lessSpending}</span>
                            <HeadlineFigure>{fmt.amount(book.spent)}</HeadlineFigure>
                        </>
                    ) : (
                        <>
                            <span className="text-muted-foreground">{copy.spent}</span>
                            <HeadlineFigure>{fmt.amount(book.spent)}</HeadlineFigure>
                        </>
                    )}
                </span>
                <span className="flex shrink-0 items-center gap-3">
                    {incomeTracking && book.income > 0 ? (
                        <span className="flex items-baseline gap-1">
                            <span>{copy.kept}</span>
                            <HeadlineFigure>{fmt.amount(book.kept)}</HeadlineFigure>
                        </span>
                    ) : null}
                    <Button
                        className="text-app-label h-7 gap-1 px-2 font-normal"
                        nativeButton={false}
                        render={
                            <Link
                                search={onwardSearch("/insights/cash-flow")}
                                to="/insights/cash-flow"
                                viewTransition={viewTransition("push-left")}
                            />
                        }
                        size="sm"
                        type="button"
                        variant="ghost"
                    >
                        {copy.cashFlow}
                    </Button>
                </span>
            </div>
        </>
    );
}
