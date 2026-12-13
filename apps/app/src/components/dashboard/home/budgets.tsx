import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import ArrowRight02Icon from "@hugeicons/core-free-icons/ArrowRight02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { Link } from "@tanstack/react-router";
import { Button } from "panelui-web/button";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useBudgetFlows } from "@/components/dashboard/budgets/flow-context";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { spendSeries } from "@/lib/dashboard-series";
import type { CategoryBudget } from "@/lib/dashboard-series";
import type { BudgetTarget } from "@/lib/dashboard-series-ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";

import { PanelHeading } from "./card-frame";
import { useCategoryName, useWholeMoney } from "./format";
import { budgetRows, rangeBudgets } from "./model";
import type { SetupState } from "./model";

const ROWS_SHOWN = 5;
const PERCENT = 100;
const METER = "mt-1.5 block h-[3px] overflow-hidden rounded-full bg-app-fill";

function AddBudget({ categoryId }: { categoryId: string | null }) {
    const { setup: copy } = useIntlayer("dashboard-home");
    const { open } = useBudgetFlows();
    return (
        <Button onClick={() => open({ categoryId, kind: "new" })} size="sm" variant="outline">
            <HugeiconsIcon icon={Add01Icon} size={14} strokeWidth={2} />
            {copy.addBudget}
        </Button>
    );
}

function BudgetRow({ category, standing }: { category: BudgetTarget; standing: CategoryBudget }) {
    const { filters, ledger, setFilters } = useDashboard();
    const { panel: copy } = useIntlayer("dashboard-home");
    const categoryName = useCategoryName();
    const { money } = useDisplayFormat();
    const { whole } = useWholeMoney(ledger.currency);
    const name = categoryName(category);
    const dimmed = filters.categories.length > 0 && !filters.categories.includes(category.topId);
    const over = standing.overBudget;
    const percent = Math.min(PERCENT, Math.round((standing.spent / Math.max(standing.effectiveLimit, 1)) * PERCENT));
    return (
        <button
            className={`block w-full py-2.5 text-start ${dimmed ? "opacity-40" : ""}`}
            onClick={() => setFilters({ category: category.topId })}
            type="button"
        >
            <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 wrap-anywhere">
                <span className="text-app-label font-medium">{name}</span>
                <span className="dash-figure text-app-muted text-app-caption ms-auto text-end">
                    <b className={`font-medium ${over ? "text-app-spend" : "text-app-ink"}`}>{whole(standing.spent)}</b>
                    {" / "}
                    {whole(standing.effectiveLimit)}
                </span>
            </span>
            {over ? (
                <span className="text-app-spend text-app-caption mt-0.5 block wrap-anywhere">
                    {copy.overAmount({ amount: money(-standing.remaining, ledger.currency) })}
                </span>
            ) : null}
            <span className={METER}>
                <span
                    className={`block h-full rounded-full ${over ? "bg-app-spend" : "bg-app-ink"}`}
                    style={{ width: `${percent}%` }}
                />
            </span>
        </button>
    );
}

function FadedBars() {
    return (
        <div aria-hidden className="mt-4 flex flex-col gap-2">
            {["w-2/3", "w-5/6", "w-1/2", "w-3/4", "w-1/3"].map((width, index) => (
                <span
                    key={width}
                    className={`rounded-app-xs border-app-ghost h-2 border ${width}`}
                    style={{ opacity: 0.6 - index * 0.12 }}
                />
            ))}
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
        <section
            className={`min-w-0 p-5 @max-[40rem]:px-0 @max-[40rem]:pb-0 @max-[40rem]:first:pt-0 ${setup?.step === "budget" ? "ring-app-tint rounded-app-xl ring-1" : ""}`}
        >
            <PanelHeading action={<AddBudget categoryId={biggest?.id ?? null} />}>{copy.budgets}</PanelHeading>
            <div className="mt-3 min-w-0">
                <p className="text-app-body text-app-ink font-medium">{copy.budgetsEmptyTitle}</p>
                <p className="text-app-caption text-app-muted mt-1 max-w-96 wrap-anywhere">{line}</p>
            </div>
            <FadedBars />
        </section>
    );
}

export function Budgets({ setup }: { setup: SetupState | null }) {
    const { filters, ledger } = useDashboard();
    const { panel: copy } = useIntlayer("dashboard-home");
    const { whole } = useWholeMoney(ledger.currency);
    const { left, limit, over, rows } = budgetRows(ledger, rangeBudgets(ledger, filters.range));
    if (rows.length === 0) {
        return <NoBudgets setup={setup} />;
    }
    return (
        <section className="min-w-0 p-5 @max-[40rem]:px-0 @max-[40rem]:pb-0 @max-[40rem]:first:pt-0">
            <PanelHeading action={<AddBudget categoryId={null} />}>{copy.budgets}</PanelHeading>
            <p className="text-app-caption text-app-muted mt-2">
                {copy.onTrackCount({ count: rows.length - over, total: rows.length })} {copy.onTrackLabel}
            </p>
            <div className="mt-2 flex flex-col">
                {rows.slice(0, ROWS_SHOWN).map(({ category, standing }) => (
                    <BudgetRow category={category} key={category.id} standing={standing} />
                ))}
            </div>
            <div className="border-app-rule text-app-caption mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 border-t pt-3 wrap-anywhere">
                <span className="text-app-muted">{left < 0 ? copy.budgetOverTotal : copy.budgetLeft}</span>
                <span className={`dash-figure font-medium ${left < 0 ? "text-app-spend" : "text-app-ink"}`}>
                    {whole(Math.abs(left))}
                </span>
                <span className="text-app-muted">
                    {copy.of} {whole(limit)}
                </span>
                <Link
                    className="text-app-tint text-app-label ms-auto inline-flex items-center gap-1 font-medium"
                    to="/budgets"
                    viewTransition={viewTransition("push-left")}
                >
                    {copy.details}
                    <HugeiconsIcon icon={ArrowRight02Icon} size={14} strokeWidth={2} />
                </Link>
            </div>
        </section>
    );
}
