import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import { getRouteApi } from "@tanstack/react-router";
import { Fragment, useContext, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { useAccountFlows } from "@/components/dashboard/accounts/flows";
import { Glyph } from "@/components/dashboard/accounts/glyph";
import { useCategoryName } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { NO_TAG } from "@/components/dashboard/transactions/options";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { UNCATEGORIZED_ID, rowsBetween, total } from "@/lib/dashboard-series-ledger";
import { periodKindOf, periodKeyIn } from "@/lib/dashboard-series-period";
import type { Period } from "@/lib/dashboard-series-period";
import { useTagBooks } from "@/lib/ledger-db";
import { LedgerSettingsContext } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { spanLinkOf, transactionsSearchOf } from "../flow/links";
import type { TransactionsLinkSearch } from "../flow/links";
import { useInsightsFormat } from "../format";
import { useCategoryColors, distinctColors } from "../shell/colors";
import { CONTROL } from "../shell/control";
import { Headline, HeadlineFigure } from "../shell/headline";
import { CategoryDot } from "../shell/parts";
import { MoverChart, RemainingList } from "./chart";
import type { ChartMode } from "./chart";
import { UNTAGGED_ID, firstDayOf } from "./model";
import { DIMENSIONS, METRICS } from "./options";
import type { Metric } from "./options";
import { BreakdownInspector } from "./panel";
import { focusIdOf, headlineOf, rankChartOf, subcategoriesOf } from "./ranks";
import type { RankChart, RankSeries, SubRow } from "./ranks";
import { patched, selectionSpan, viewOf } from "./search";
import type { BreakdownView, ViewPatch } from "./search";
import { SubcategoryTable } from "./table";

const route = getRouteApi("/_account/_app/insights/breakdown");
const FIGURE_TOKEN = "__figure__";

function useView() {
    const search = route.useSearch();
    const navigate = route.useNavigate();
    const view = viewOf(search);
    const go = (patch: ViewPatch, dissolve: boolean) =>
        navigate({
            replace: true,
            resetScroll: false,
            search: (prev) => patched(prev, patch),
            viewTransition: dissolve ? viewTransition("dissolve") : false,
        });
    return {
        close: () => go({ selected: null }, false),
        select: (selected: string, column: string | null) => go({ selected, column }, false),
        setView: (patch: ViewPatch) => go(patch, true),
        view,
    };
}

interface SegmentedOption<Value extends string> {
    label: ReactNode;
    value: Value;
}

function Segmented<Value extends string>({
    ariaLabel,
    className,
    onChange,
    options,
    value,
}: {
    ariaLabel: string;
    className?: string;
    onChange: (value: Value) => void;
    options: readonly SegmentedOption<Value>[];
    value: Value;
}) {
    return (
        <Tabs
            className={cn("min-w-0 gap-0", className)}
            onValueChange={(next) => {
                const picked = options.find((option) => option.value === next);
                if (picked) {
                    onChange(picked.value);
                }
            }}
            value={value}
        >
            <TabsList
                aria-label={ariaLabel}
                className="bg-app-rail rounded-app-sm inline-flex h-auto w-fit max-w-full [scrollbar-width:none] gap-0.5 overflow-x-auto p-[3px] group-data-horizontal/tabs:h-auto"
                variant="default"
            >
                {options.map((option) => (
                    <TabsTrigger
                        className="text-muted-foreground hover:text-app-ink data-active:bg-app-group data-active:text-app-ink rounded-app-xs text-app-label h-7 min-w-0 flex-none px-2.5 font-medium wrap-anywhere whitespace-normal group-data-[variant=default]/tabs-list:data-active:shadow-(--shadow-app-segment)"
                        key={option.value}
                        value={option.value}
                    >
                        {option.label}
                    </TabsTrigger>
                ))}
            </TabsList>
        </Tabs>
    );
}

interface ControlsProps {
    className?: string;
    mode: ChartMode;
    onMode: (mode: ChartMode) => void;
    setView: (patch: ViewPatch) => void;
    view: BreakdownView;
}

function Controls({ className, mode, onMode, setView, view }: ControlsProps) {
    const { ledger, filters } = useDashboard();
    const copy = useIntlayer("dashboard-insights-breakdown");
    const { incomeTracking } = useContext(LedgerSettingsContext);
    const categoryName = useCategoryName();
    const categoryColor = useCategoryColors();
    const chosen = filters.category === null ? undefined : ledger.categories.get(filters.category);
    const options = DIMENSIONS.map((dimension) => ({
        label: copy.by[dimension].value,
        value: dimension,
    }));
    const dimensionLabel = copy.by[view.dimension].value;
    return (
        <div className={cn("flex min-w-0 flex-wrap items-center gap-2", className)}>
            <Select
                items={options}
                onValueChange={(next) => {
                    const picked = DIMENSIONS.find((dimension) => dimension === next);
                    if (picked) {
                        setView({ by: picked === "category" ? null : picked, selected: null, tag: null });
                    }
                }}
                value={view.dimension}
            >
                <SelectTrigger aria-label={copy.by.label.value} className={CONTROL}>
                    <SelectValue placeholder={dimensionLabel}>{dimensionLabel}</SelectValue>
                </SelectTrigger>
                <SelectContent align="start">
                    {options.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                            {option.label}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
            {chosen ? (
                <Button
                    className="h-8 gap-1.5 px-2.5"
                    onClick={() => setView({ category: null, selected: null })}
                    size="sm"
                    type="button"
                    variant="outline"
                >
                    <CategoryDot color={categoryColor(chosen.id)} />
                    <span className="min-w-0 truncate">{categoryName({ id: chosen.id, name: chosen.name })}</span>
                    <Glyph icon={Cancel01Icon} size={14} />
                    <span className="sr-only">{copy.cards.clearCategory}</span>
                </Button>
            ) : null}
            <div className="flex min-w-0 flex-wrap items-center gap-2 sm:ml-auto">
                {incomeTracking ? (
                    <Segmented
                        ariaLabel={copy.metric.label.value}
                        onChange={(metric: Metric) => setView({ show: metric === "spent" ? null : metric })}
                        options={METRICS.map((metric) => ({ label: copy.metric[metric], value: metric }))}
                        value={view.metric}
                    />
                ) : null}
                <Segmented
                    ariaLabel={copy.mode.label.value}
                    onChange={(next: ChartMode) => onMode(next)}
                    options={[
                        { label: copy.mode.rank, value: "rank" },
                        { label: copy.mode.amount, value: "amount" },
                    ]}
                    value={mode}
                />
            </div>
        </div>
    );
}

function useRanks(view: BreakdownView, chart: RankChart | null) {
    const { filters, ledger } = useDashboard();
    const tags = useTagBooks();
    const { accounts, category, span } = filters;
    const scope = { accounts };
    const kind = periodKindOf(span.key) ?? "month";
    const dimension = view.dimension === "category" && category !== null ? "subcategory" : view.dimension;
    const query = { category, dimension, metric: view.metric };
    const built = chart ?? rankChartOf(ledger, scope, span, { ...query, selected: view.selected }, tags);
    return { built, dimension, kind, ledger, query, scope, span, tags };
}

function EmptyPanel({ action, body, title }: { action?: ReactNode; body: ReactNode; title: ReactNode }) {
    return (
        <Empty className="py-10">
            <EmptyHeader>
                <EmptyTitle className="text-app-body text-app-ink font-medium">{title}</EmptyTitle>
                <EmptyDescription className="text-app-label text-app-muted max-w-96">{body}</EmptyDescription>
            </EmptyHeader>
            {action === undefined ? null : (
                <EmptyContent className="mt-0 flex-row flex-wrap justify-center">{action}</EmptyContent>
            )}
        </Empty>
    );
}

function Nothing({ filtered, metric, onClear }: { filtered: boolean; metric: Metric; onClear: () => void }) {
    const { ledger, filters } = useDashboard();
    const copy = useIntlayer("dashboard-insights-breakdown");
    const { open } = useAccountFlows();
    const fmt = useInsightsFormat(ledger);
    const kind = periodKindOf(filters.span.key) ?? "month";
    const last = ledger.today < filters.span.to ? ledger.today : filters.span.to;
    const income = total(ledger, rowsBetween(ledger, { accounts: filters.accounts }, filters.span.from, last, true));
    const lines = {
        income: copy.empty.nothingIncome,
        net: copy.empty.nothingNet,
        spent: copy.empty.nothingSpent[kind],
    };
    const line = lines[metric];
    if (filtered) {
        return (
            <div className="mt-6">
                <EmptyPanel
                    action={
                        <Button onClick={onClear} size="sm" type="button" variant="outline">
                            {copy.empty.clearFilters}
                        </Button>
                    }
                    body={copy.empty.noMatchesLine}
                    title={copy.empty.noMatchesTitle}
                />
            </div>
        );
    }
    return (
        <div className="mt-6">
            <EmptyPanel
                action={
                    <Button onClick={() => open({ kind: "entry" })} size="sm" type="button">
                        <Glyph icon={Add01Icon} size={16} />
                        {copy.empty.add}
                    </Button>
                }
                body={
                    metric === "spent" && income > 0 ? (
                        <>
                            {line} {copy.empty.income({ amount: fmt.amount(income) })}
                        </>
                    ) : (
                        line
                    )
                }
                title={copy.empty.title}
            />
        </div>
    );
}

function withFigure(sentence: string, figure: ReactNode) {
    const parts = sentence.split(FIGURE_TOKEN);
    if (parts.length === 1) {
        return sentence;
    }
    return parts.map((part, index) => (
        <Fragment key={index}>
            {part}
            {index < parts.length - 1 ? <HeadlineFigure>{figure}</HeadlineFigure> : null}
        </Fragment>
    ));
}

const transactionTypeOf = (metric: Metric) => {
    if (metric === "spent") {
        return "expenses";
    }
    if (metric === "income") {
        return "income";
    }
    return "all";
};

export function BreakdownScreen() {
    const controls = useView();
    const { filters, ledger, setFilters } = useDashboard();
    const copy = useIntlayer("dashboard-insights-breakdown");
    const { locale } = useLocale();
    const tags = useTagBooks();
    const categoryColor = useCategoryColors();
    const categoryName = useCategoryName();
    const fmt = useInsightsFormat(ledger);
    const [mode, setMode] = useState<ChartMode>("rank");
    const [stepDir, setStepDir] = useState<"next" | "prev" | undefined>(undefined);

    const first = useRanks(controls.view, null);
    let chart = first.built;
    const headline = headlineOf(chart);
    const defaultId = focusIdOf(chart, headline);
    if (
        controls.view.selected === null &&
        defaultId !== null &&
        !chart.visible.some((series) => series.id === defaultId)
    ) {
        chart = rankChartOf(ledger, first.scope, first.span, { ...first.query, selected: defaultId }, first.tags);
    }
    const { dimension, kind, query, scope, span } = first;
    const empty = chart.counts.every((count) => count === 0);
    const filtered = filters.category !== null || filters.accounts.length > 0;
    const clear = () => {
        setFilters({ accounts: [], category: null });
        controls.setView({ selected: null, tag: null });
    };

    const liveTags = tags.tags.filter((tag) => tag.deletedAt === null);
    const tagPalette = distinctColors(liveTags.map((tag) => tag.color));
    const tagColors = new Map(liveTags.map((tag, index) => [tag.localId, tagPalette[index] ?? categoryColor(null)]));
    const colorOf = (series: RankSeries) => {
        if (dimension === "tag") {
            return series.id === UNTAGGED_ID ? categoryColor(null) : (tagColors.get(series.id) ?? categoryColor(null));
        }
        if (dimension === "subcategory") {
            const base = categoryColor(series.categoryId);
            return series.parent === null ? base : `color-mix(in oklab, ${base} 83%, var(--color-app-ink))`;
        }
        return categoryColor(series.categoryId || series.id || null);
    };
    const labelOf = (series: RankSeries) => {
        if (series.id === UNTAGGED_ID) {
            return copy.table.untagged.value;
        }
        if (dimension === "tag") {
            return `#${series.name}`;
        }
        if (dimension === "category" || dimension === "subcategory" || series.id === UNCATEGORIZED_ID) {
            return categoryName({
                id: series.id === UNCATEGORIZED_ID ? series.id : series.categoryId,
                name: series.name,
            });
        }
        return series.name;
    };
    const amountOf = (value: number) => (controls.view.metric === "net" ? fmt.signedWhole(value) : fmt.whole(value));
    const deltaOf = (value: number) => fmt.signed(value);
    const formatMonth = (period: Period) => fmt.spanTick(period);
    const formatAxis = (value: number) => fmt.compact(value);

    const selectedSeries =
        controls.view.selected === null
            ? null
            : (chart.series.find((series) => series.id === controls.view.selected) ?? null);
    const tableSeries =
        selectedSeries ??
        (defaultId === null ? null : (chart.series.find((series) => series.id === defaultId) ?? null));
    const subRows =
        tableSeries === null ? [] : subcategoriesOf(ledger, scope, span, query, tags, tableSeries.id, chart.columns);

    const headlineTitle = (() => {
        if (headline === null) {
            return copy.empty.title.value;
        }
        if (headline.kind === "single") {
            return withFigure(
                copy.headline.single({
                    amount: FIGURE_TOKEN,
                    month: fmt.spanShort(headline.period),
                    name: labelOf(headline.leader),
                }).value,
                amountOf(headline.amount)
            );
        }
        if (headline.kind === "tie") {
            const names = headline.names.map(labelOf);
            if (names.length === 2) {
                return withFigure(
                    copy.headline.tieTwo({ a: names[0] ?? "", b: names[1] ?? "", rank: FIGURE_TOKEN }).value,
                    String(headline.rank)
                );
            }
            const list = new Intl.ListFormat(locale, { style: "long", type: "conjunction" }).format(names);
            return withFigure(copy.headline.tieMany({ names: list, rank: FIGURE_TOKEN }).value, String(headline.rank));
        }
        if (headline.kind === "mover") {
            const name = labelOf(headline.series);
            const places = Math.abs(headline.delta);
            if (headline.delta > 0) {
                return places === 1
                    ? copy.headline.riseOne({ name }).value
                    : withFigure(copy.headline.riseMany({ name, places: FIGURE_TOKEN }).value, String(places));
            }
            return places === 1
                ? copy.headline.fallOne({ name }).value
                : withFigure(copy.headline.fallMany({ name, places: FIGURE_TOKEN }).value, String(places));
        }
        return copy.headline.steady.value;
    })();
    const headlineSupport = (() => {
        if (headline === null) {
            return undefined;
        }
        if (headline.kind === "single") {
            const earliestKey = periodKeyIn(kind, firstDayOf(ledger), ledger);
            return earliestKey === headline.period.key
                ? copy.headline.singleFirst.value
                : copy.headline.singleSupport.value;
        }
        if (headline.kind === "tie") {
            const came =
                headline.names.length === 2
                    ? copy.headline.tieBoth({ amount: FIGURE_TOKEN }).value
                    : copy.headline.tieEach({ amount: FIGURE_TOKEN }).value;
            const parts: ReactNode[] = [withFigure(came, amountOf(headline.amount))];
            if (headline.next !== null) {
                parts.push(
                    " ",
                    withFigure(
                        copy.headline.nextRank({ name: labelOf(headline.next.series), rank: FIGURE_TOKEN }).value,
                        String(headline.next.rank)
                    )
                );
            }
            return parts;
        }
        if (headline.kind === "mover") {
            return copy.headline.fromTo({
                from: String(headline.from.rank),
                fromMonth: fmt.spanShort(headline.from.period),
                to: String(headline.to.rank),
                toMonth: fmt.spanShort(headline.to.period),
            }).value;
        }
        return copy.headline.steadySince({ month: fmt.spanShort(headline.since) }).value;
    })();

    const selectedSpan = selectionSpan(chart.columns, controls.view.column, span);
    const choose = (id: string, column?: string) => {
        setStepDir(undefined);
        const current = controls.view.selected;
        if (current === id && column === undefined && selectedSpan.key === chart.columns.at(-1)?.key) {
            const series = chart.series.find((each) => each.id === id);
            const rank = series?.latestRank ?? null;
            if (rank !== null) {
                const tied = chart.series.filter((each) => each.latestRank === rank);
                if (tied.length > 1) {
                    const index = tied.findIndex((each) => each.id === id);
                    const next = tied[(index + 1) % tied.length];
                    if (next !== undefined) {
                        controls.select(next.id, null);
                        return;
                    }
                }
            }
        }
        controls.select(id, column ?? null);
    };
    const close = () => {
        setStepDir(undefined);
        controls.close();
    };
    const step = (by: 1 | -1) => {
        const selectable = chart.series;
        if (selectable.length === 0) {
            return;
        }
        const selectedId = controls.view.selected;
        const index = selectedId === null ? -1 : selectable.findIndex((each) => each.id === selectedId);
        let nextIndex = Math.min(Math.max(index + by, 0), selectable.length - 1);
        if (index === -1) {
            nextIndex = by === 1 ? 0 : selectable.length - 1;
        }
        const next = selectable[nextIndex];
        if (next === undefined || next.id === selectedId) {
            return;
        }
        setStepDir(by === 1 ? "next" : "prev");
        controls.select(next.id, selectedSpan.key);
    };
    const linkOf = (row: SubRow): TransactionsLinkSearch => {
        const search: Parameters<typeof transactionsSearchOf>[0] = {
            accounts: filters.accounts,
            ...spanLinkOf(span, ledger.today),
            type: transactionTypeOf(controls.view.metric),
        };
        if (dimension === "tag" && tableSeries !== null) {
            search.tags = tableSeries.id === UNTAGGED_ID ? NO_TAG : tableSeries.id;
        } else if (dimension === "category" && tableSeries !== null) {
            search.category = tableSeries.id;
        } else if (dimension === "subcategory" && tableSeries !== null) {
            search.category = tableSeries.categoryId;
        } else if (dimension === "merchant") {
            search.category = row.categoryId;
        }
        return transactionsSearchOf(search);
    };
    const subColor = (row: SubRow, index: number) => {
        const base = categoryColor(row.categoryId || row.id);
        return `color-mix(in oklab, ${base} ${index === 0 ? 83 : 58}%, var(--color-app-ink))`;
    };
    const panelColorOf = (row: RankSeries) => colorOf(row);
    const ariaLabel = copy.chart.aria({
        kind: copy.by[dimension].value,
        metric: copy.metric[controls.view.metric].value,
    }).value;

    return (
        <>
            {empty ? (
                <Controls
                    className="mt-4"
                    mode={mode}
                    onMode={setMode}
                    setView={controls.setView}
                    view={controls.view}
                />
            ) : (
                <div className="flex min-w-0 flex-wrap items-end justify-between gap-x-5 gap-y-1">
                    <Headline className="min-w-0 flex-1" support={headlineSupport} title={headlineTitle} />
                    <Controls
                        className="pb-6 max-md:pb-4"
                        mode={mode}
                        onMode={setMode}
                        setView={controls.setView}
                        view={controls.view}
                    />
                </div>
            )}
            {empty ? (
                <Nothing filtered={filtered} metric={controls.view.metric} onClear={clear} />
            ) : (
                <div className="flex min-w-0 items-start gap-4">
                    <div className="@container min-w-0 flex-1">
                        <MoverChart
                            ariaLabel={ariaLabel}
                            chart={chart}
                            colorOf={colorOf}
                            dimensionLabel={copy.by[dimension].value}
                            defaultId={defaultId}
                            formatAmount={amountOf}
                            formatAxis={formatAxis}
                            formatMonth={formatMonth}
                            labelOf={labelOf}
                            mode={mode}
                            onSelect={choose}
                            selectedId={controls.view.selected}
                        />
                        {tableSeries === null ? null : (
                            <SubcategoryTable
                                colorOf={subColor}
                                columns={chart.columns}
                                formatDelta={deltaOf}
                                formatMonth={formatMonth}
                                formatValue={amountOf}
                                linkOf={linkOf}
                                metric={controls.view.metric}
                                name={labelOf(tableSeries)}
                                rows={subRows}
                            />
                        )}
                        <RemainingList
                            colorOf={colorOf}
                            formatAmount={amountOf}
                            labelOf={labelOf}
                            onSelect={choose}
                            remaining={chart.remaining}
                            selectedId={controls.view.selected}
                        />
                    </div>
                    <BreakdownInspector
                        colorOf={panelColorOf}
                        dimension={dimension}
                        label={selectedSeries === null ? null : labelOf(selectedSeries)}
                        metric={controls.view.metric}
                        onClose={close}
                        onStep={step}
                        row={selectedSeries}
                        span={selectedSpan}
                        selectedId={controls.view.selected}
                        step={stepDir}
                    />
                </div>
            )}
        </>
    );
}
