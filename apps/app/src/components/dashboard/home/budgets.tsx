import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { BudgetMeter, TodayKey } from "@/components/dashboard/budgets/budget-meter";
import { useBudgetFlows } from "@/components/dashboard/budgets/flow-context";
import { todayShareOf } from "@/components/dashboard/budgets/meter-share";
import { isNear } from "@/components/dashboard/budgets/near";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { spendSeries } from "@/lib/dashboard-series";
import type { CategoryBudget } from "@/lib/dashboard-series";
import type { BudgetTarget } from "@/lib/dashboard-series-ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { staggerStyle, useCategoryName, useWholeMoney } from "./format";
import { budgetRows, rangeBudgets } from "./model";
import type { SetupState } from "./model";

const LINK =
    "text-app-ink decoration-app-rule hover:decoration-app-ink text-app-label inline-flex h-auto cursor-pointer items-center rounded-app-xs px-0 py-0 font-medium underline decoration-1 underline-offset-[3px] hover:bg-transparent";

function AddBudget({ categoryId, className }: { categoryId: string | null; className?: string }) {
    const { setup: copy } = useIntlayer("dashboard-home");
    const { open } = useBudgetFlows();
    return (
        <Button
            variant="ghost"
            className={cn(LINK, className)}
            onClick={() => open({ categoryId, kind: "new" })}
            type="button"
        >
            {copy.addBudget}
        </Button>
    );
}

function BudgetRow({ category, index, standing }: { category: BudgetTarget; index: number; standing: CategoryBudget }) {
    const { filters, ledger, setFilters } = useDashboard();
    const { panel: copy } = useIntlayer("dashboard-home");
    const categoryName = useCategoryName();
    const { money } = useDisplayFormat();
    const { whole } = useWholeMoney(ledger.currency);
    const name = categoryName(category);
    const dimmed = filters.categories.length > 0 && !filters.categories.includes(category.topId);
    const over = standing.overBudget;
    const { ownLimit } = standing;
    const near = isNear(standing.effectiveLimit, standing.spent, ledger.currency);
    const underColor = near ? "var(--color-app-warn)" : category.color;
    const color = over ? "var(--color-app-danger-text)" : underColor;
    return (
        // Beside the button, not in it: a screen reader drops a meter inside one. The overlay takes clicks on the bar.
        <div className={cn("app-home-row-in relative", dimmed && "opacity-40")} style={staggerStyle(index)}>
            <button
                className="focus-visible:after:rounded-app-sm focus-visible:after:outline-app-focus block w-full text-start wrap-anywhere outline-none after:absolute after:inset-0 after:z-10 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2"
                onClick={() => setFilters({ category: category.topId })}
                type="button"
            >
                <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="text-app-label text-app-ink font-medium">{name}</span>
                    {over ? (
                        <span className="text-app-danger-text dash-figure text-app-caption">
                            {copy.overAmount({ amount: money(-standing.remaining, ledger.currency) })}
                        </span>
                    ) : null}
                    <span className="dash-figure text-app-label ms-auto text-end">
                        <span className="text-app-ink">{whole(standing.spent)}</span>
                        <span className="text-app-muted"> {copy.of} </span>
                        <span className="text-app-muted">
                            {ownLimit ? money(ownLimit.amount, ownLimit.currency) : whole(standing.effectiveLimit)}
                        </span>
                    </span>
                </span>
            </button>
            {ownLimit ? null : (
                <div className="mt-2">
                    <BudgetMeter
                        className="bg-app-track h-[3px]"
                        color={color}
                        index={index}
                        limit={standing.effectiveLimit}
                        name={name}
                        spent={standing.spent}
                        todayShare={todayShareOf(standing.from, standing.to, ledger.today)}
                    />
                </div>
            )}
        </div>
    );
}

function NoBudgets({ setup }: { setup: SetupState | null }) {
    const { filters, ledger } = useDashboard();
    const { panel: copy, setup: setupCopy } = useIntlayer("dashboard-home");
    const categoryName = useCategoryName();
    const biggest = (() => {
        if (setup) {
            return setup.firstSpendTopId ? ledger.categories.get(setup.firstSpendTopId) : undefined;
        }
        const { categories } = spendSeries(ledger, filters.range, { accounts: filters.accounts, category: null });
        const [top] = categories.toSorted((a, b) => b.total - a.total);
        return top ? ledger.categories.get(top.id) : undefined;
    })();
    let line: ReactNode = copy.budgetsEmptyLine;
    if (biggest) {
        line = setup
            ? setupCopy.budgetFirstSpend({ name: categoryName(biggest) })
            : copy.budgetBiggest({ name: categoryName(biggest) });
    }
    return (
        <section className="min-w-0">
            <h2 className="text-app-compact font-semibold">{copy.budgets}</h2>
            <Empty className="py-8">
                <EmptyHeader>
                    <EmptyTitle className="text-app-body text-app-ink font-medium">{copy.budgetsEmptyTitle}</EmptyTitle>
                    <EmptyDescription className="text-app-label text-app-muted max-w-96">{line}</EmptyDescription>
                </EmptyHeader>
                <EmptyContent className="mt-0">
                    <AddBudget categoryId={biggest?.id ?? null} />
                </EmptyContent>
            </Empty>
        </section>
    );
}

export function Budgets({ setup }: { setup: SetupState | null }) {
    const { filters, ledger } = useDashboard();
    const { panel: copy } = useIntlayer("dashboard-home");
    const { whole } = useWholeMoney(ledger.currency);
    const { left, limit, over, priced, rows } = budgetRows(ledger, rangeBudgets(ledger, filters.range));
    if (rows.length === 0) {
        return <NoBudgets setup={setup} />;
    }
    const marked = rows.some(
        ({ standing }) => !standing.ownLimit && todayShareOf(standing.from, standing.to, ledger.today) !== null
    );
    return (
        <section className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <h2 className="text-app-compact me-auto font-semibold">{copy.budgets}</h2>
                {marked ? <TodayKey className="text-app-muted text-app-label" /> : null}
                <span className="dash-figure text-app-muted text-app-label">
                    {copy.onTrackCount({ count: rows.length - over, total: rows.length })} {copy.onTrackLabel}
                </span>
                <AddBudget categoryId={null} />
            </div>
            <div className="mt-4 grid gap-x-8 gap-y-5 @4xl:grid-cols-3">
                {rows.map(({ category, standing }, index) => (
                    <BudgetRow category={category} index={index} key={category.id} standing={standing} />
                ))}
            </div>
            <div className="border-app-rule mt-5 flex flex-wrap items-center gap-x-2 gap-y-1 border-t pt-3">
                {priced ? (
                    <span className="dash-figure text-app-muted text-app-caption">
                        <span>{left < 0 ? copy.budgetOverTotal : copy.budgetLeft}</span>{" "}
                        <span className={left < 0 ? "text-app-spend" : "text-app-ink"}>{whole(Math.abs(left))}</span>{" "}
                        <span>{copy.of}</span> <span>{whole(limit)}</span>
                    </span>
                ) : null}
                <Link className={cn(LINK, "ms-auto")} to="/budgets" viewTransition={viewTransition("push-left")}>
                    {copy.details}
                </Link>
            </div>
        </section>
    );
}
