import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { Link } from "@tanstack/react-router";
import { useIntlayer } from "react-intlayer";

import { useAccountFlows } from "@/components/dashboard/accounts/flows";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { searchPatch } from "@/components/dashboard/shell/filters";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { NEUTRAL_COLOR } from "@/lib/dashboard-series-ledger";
import { useNumberLocale } from "@/lib/exchange-locale";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";

import { staggerStyle, useCategoryName } from "./format";
import { Meter } from "./meter";
import { spendSplit } from "./model";
import type { SetupState, SpendSlice } from "./model";

const PERCENT = 100;

export function CategoriesPanel({ setup }: { setup: SetupState | null }) {
    const { filters, ledger, setFilters } = useDashboard();
    const copy = useIntlayer("dashboard-home");
    const { add } = useIntlayer("dashboard");
    const { empty } = useIntlayer("dashboard-ledger");
    const { open } = useAccountFlows();
    const categoryName = useCategoryName();
    const { money } = useDisplayFormat();
    const numberLocale = useNumberLocale();
    const percent = new Intl.NumberFormat(numberLocale, { maximumFractionDigits: 0, style: "percent" });
    // Keep the denominator stable while a person selects more than one category.
    const split = spendSplit(ledger, filters.range, filters, []);
    const slices = [...split.slices, ...(split.rest ? [split.rest] : [])];
    const firstEntry = setup !== null && setup.spent === 0 && !setup.done.entry;
    const filtered = filters.accounts.length > 0 || filters.categories.length > 0;
    const search = searchPatch({
        accounts: filters.accounts,
        categories: filters.categories,
        period: filters.period.key,
        range: filters.choice,
    });
    const nameOf = (slice: SpendSlice) => {
        if (slice.id === "rest") {
            return copy.hero.rest;
        }
        const category = ledger.categories.get(slice.id);
        return category ? categoryName(category) : "";
    };
    const colorOf = (slice: SpendSlice) =>
        slice.id === "rest" ? "var(--color-app-strong)" : (ledger.categories.get(slice.id)?.color ?? NEUTRAL_COLOR);
    const toggle = (id: string) => {
        if (filters.categories.includes(id)) {
            setFilters({ categories: filters.categories.filter((each) => each !== id) });
            return;
        }
        setFilters({ categories: [...filters.categories, id] });
    };
    const body = (slice: SpendSlice, index: number) => {
        const amount = money(slice.amount, ledger.currency);
        const percentLabel = percent.format(slice.percent / PERCENT);
        return (
            <>
                <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 wrap-anywhere">
                    <span className="text-app-label text-app-ink font-medium">{nameOf(slice)}</span>
                    <span className="dash-figure text-app-label ms-auto text-end">{amount}</span>
                    <span className="dash-figure text-app-muted text-app-caption min-w-9 text-end">{percentLabel}</span>
                </span>
                <Meter
                    color={colorOf(slice)}
                    index={index}
                    label={`${nameOf(slice)} ${percentLabel}`}
                    value={slice.share * PERCENT}
                />
            </>
        );
    };
    return (
        <section className="min-w-0">
            <Link
                className="text-app-compact inline-flex min-w-0 items-center gap-1.5 font-semibold underline-offset-4 hover:underline"
                search={search}
                to="/insights/breakdown"
                viewTransition={viewTransition("push-left")}
            >
                <h2 className="wrap-anywhere">{copy.pace.categories}</h2>
            </Link>
            {slices.length === 0 ? (
                <Empty className="py-6">
                    <EmptyHeader>
                        <EmptyTitle className="text-app-body text-app-ink font-medium">
                            {firstEntry ? copy.hero.emptyTitle : copy.hero.quietTitle}
                        </EmptyTitle>
                        <EmptyDescription className="text-app-label text-app-muted max-w-80">
                            {firstEntry ? copy.hero.emptyLine : copy.hero.quietLine}
                        </EmptyDescription>
                    </EmptyHeader>
                    <EmptyContent className="mt-0">
                        {filtered ? (
                            <Button
                                onClick={() => setFilters({ accounts: [], categories: [] })}
                                type="button"
                                variant="outline"
                            >
                                {empty.clearAll}
                            </Button>
                        ) : (
                            <Button onClick={() => open({ kind: "entry" })} type="button" variant="outline">
                                <HugeiconsIcon icon={Add01Icon} strokeWidth={2} />
                                {add.entry}
                            </Button>
                        )}
                    </EmptyContent>
                </Empty>
            ) : (
                <div className="mt-4 flex flex-col gap-3.5">
                    {slices.map((slice, index) =>
                        slice.id === "rest" ? (
                            <Link
                                className="app-home-row-in hover:bg-app-hover rounded-app-sm focus-visible:bg-app-hover -mx-2 flex flex-col gap-2 px-2 py-1 text-start outline-none"
                                key={slice.id}
                                search={search}
                                style={staggerStyle(index)}
                                to="/insights/breakdown"
                                viewTransition={viewTransition("push-left")}
                            >
                                {body(slice, index)}
                            </Link>
                        ) : (
                            <button
                                aria-pressed={filters.categories.includes(slice.id)}
                                className="app-home-row-in hover:bg-app-hover aria-pressed:bg-app-selected rounded-app-sm focus-visible:bg-app-hover -mx-2 flex flex-col gap-2 px-2 py-1 text-start outline-none"
                                key={slice.id}
                                onClick={() => toggle(slice.id)}
                                style={staggerStyle(index)}
                                type="button"
                            >
                                {body(slice, index)}
                            </button>
                        )
                    )}
                </div>
            )}
        </section>
    );
}
