import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import PencilEdit02Icon from "@hugeicons/core-free-icons/PencilEdit02Icon";
import PlusSignIcon from "@hugeicons/core-free-icons/PlusSignIcon";
import { HugeiconsIcon } from "@hugeicons/react";
import { Link } from "@tanstack/react-router";
import { BarChart } from "panelui-web/bar-chart";
import { Button } from "panelui-web/button";
import { Kpi } from "panelui-web/kpi";
import { Table } from "panelui-web/table";
import { useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Empty } from "@/components/dashboard/home/empty";
import { useDateFormat, usePeriodTitle } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { StatusBars } from "@/components/dashboard/shell/status-bars";
import { LookTile } from "@/components/ledger/tiles";
import { liveCategories } from "@/lib/category-writes";
import { useChartMotion } from "@/lib/chart-motion";
import { spokenRow } from "@/lib/chart-speech";
import { categoryBudget } from "@/lib/dashboard-series";
import { periodOf, shiftPeriodKey } from "@/lib/dashboard-series-period";
import { useNumberLocale } from "@/lib/exchange-locale";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";
import { wholePercentFormat } from "@/lib/percent-format";

import { SettingsCard } from "../parts";
import { CategoryEditor } from "./editor";
import type { EditorTarget } from "./editor";
import { categoryFigures } from "./model";

const ENTRIES_SHOWN = 10;
const CELL = "whitespace-nowrap";
const FIGURE_NOTE = "text-app-muted text-app-label min-w-0 wrap-anywhere";

function Figure({
    children,
    label,
    quiet,
    value,
}: {
    children?: ReactNode;
    label: ReactNode;
    quiet?: boolean;
    value: ReactNode;
}) {
    return (
        <Kpi className="bg-app-group min-w-0 p-4 sm:p-5">
            <Kpi.Header>
                <Kpi.Title className="wrap-anywhere whitespace-normal">{label}</Kpi.Title>
            </Kpi.Header>
            <Kpi.Value
                className={`dash-figure text-app-compact @4xl:text-app-figure font-semibold wrap-anywhere ${quiet ? "text-muted-foreground" : ""}`}
            >
                {value}
            </Kpi.Value>
            <p className={FIGURE_NOTE}>{children}</p>
        </Kpi>
    );
}

export function CategoryDetail({ categoryId }: { categoryId: string }) {
    const copy = useIntlayer("dashboard-categories");
    const { filters, ledger } = useDashboard();
    const { money } = useDisplayFormat();
    const percent = wholePercentFormat(useNumberLocale());
    const date = useDateFormat();
    const chartMotion = useChartMotion();
    const periodTitle = usePeriodTitle(ledger.firstDayOfMonth, filters.currentKey);
    const [key, setKey] = useState(filters.currentKey);
    const [editing, setEditing] = useState<EditorTarget | null>(null);
    const [editorOpen, setEditorOpen] = useState(false);
    const edit = (target: EditorTarget) => {
        setEditing(target);
        setEditorOpen(true);
    };
    const period = periodOf(key, ledger.firstDayOfMonth);

    const live = liveCategories(ledger.books.categories);
    const category = live.find((row) => row.localId === categoryId);
    const figures = category ? categoryFigures(ledger, category, period) : null;
    const parent = live.find((row) => row.localId === category?.parentId);

    const back = (
        <Button
            aria-label={parent?.name ?? copy.title.value}
            className="text-app-muted -ml-2 h-auto min-h-8 max-w-full whitespace-normal"
            render={<Link to="/settings/categories" viewTransition={viewTransition("push-left", { back: true })} />}
            size="sm"
            variant="ghost"
        >
            <HugeiconsIcon icon={ArrowLeft01Icon} size={18} />
            <span className="min-w-0 text-left wrap-anywhere max-sm:sr-only">{parent?.name ?? copy.title}</span>
        </Button>
    );
    if (!category || !figures) {
        return (
            <>
                <div>
                    <div className="flex min-h-16 items-center">{back}</div>
                    <StatusBars />
                </div>
                <h1 className="text-muted-foreground text-app-body py-8 text-center">{copy.notFound}</h1>
            </>
        );
    }

    const budget = categoryBudget(ledger, category.localId, period);
    const children = live
        .filter((row) => row.parentId === category.localId)
        .toSorted((a, b) => a.sortOrder - b.sortOrder);
    const childTotal = (id: string) =>
        figures.parts.filter((row) => row.categoryId === id).reduce((sum, row) => sum + row.amount, 0);
    const unfiled = figures.parts
        .filter((row) => row.categoryId === category.localId)
        .reduce((sum, row) => sum + row.amount, 0);
    const months = figures.months.map((month) => ({
        key: month.key,
        now: month.key === key ? month.amount : 0,
        past: month.key === key ? 0 : month.amount,
    }));
    // SAFETY: CSSProperties has no entry for custom properties; these two only recolor the chart roles below.
    const barColors = {
        "--chart-1": category.color ?? undefined,
        "--chart-2": category.color ? `color-mix(in srgb, ${category.color} 45%, transparent)` : undefined,
    } as CSSProperties;
    const shown = figures.rows.slice(0, ENTRIES_SHOWN);
    const names = ledger.categories;

    return (
        <>
            <div>
                <div className="flex min-h-10 flex-wrap items-center gap-x-2 gap-y-2 py-1 max-lg:min-h-12">
                    {back}
                    <LookTile look={category} size="lg" />
                    <h1 className="text-app-heading max-sm:text-app-compact min-w-0 flex-1 basis-36 font-semibold wrap-anywhere">
                        {category.name}
                    </h1>
                    <div className="flex items-center gap-1">
                        <Button
                            aria-label={copy.previousMonth.value}
                            onClick={() => setKey(shiftPeriodKey(key, -1))}
                            size="icon-sm"
                            variant="ghost"
                        >
                            <HugeiconsIcon icon={ArrowLeft01Icon} size={18} />
                        </Button>
                        <span className="dash-figure text-app-label font-medium whitespace-nowrap">
                            {periodTitle(period)}
                        </span>
                        <Button
                            aria-label={copy.nextMonth.value}
                            disabled={key >= filters.currentKey}
                            onClick={() => setKey(shiftPeriodKey(key, 1))}
                            size="icon-sm"
                            variant="ghost"
                        >
                            <HugeiconsIcon icon={ArrowRight01Icon} size={18} />
                        </Button>
                    </div>
                    <Button onClick={() => edit({ doc: category })} size="sm" variant="outline">
                        <HugeiconsIcon icon={PencilEdit02Icon} size={16} />
                        {copy.edit}
                    </Button>
                </div>
                <StatusBars />
            </div>
            <div className="mt-4 flex flex-col gap-4.5">
                <div className="rounded-app-xl border-app-rule bg-app-rule grid grid-cols-1 gap-px overflow-hidden border @md:grid-cols-2 @4xl:grid-cols-4">
                    <Figure
                        label={category.income ? copy.earned : copy.spent}
                        value={money(figures.spent, ledger.currency)}
                    >
                        {copy.ofSpending({ percent: percent(figures.share) })}
                    </Figure>
                    <Figure
                        label={copy.limit}
                        quiet={!budget}
                        value={budget ? money(budget.limit, ledger.currency) : copy.noLimit.value}
                    >
                        {budget
                            ? (budget.overBudget ? copy.over : copy.under)({
                                  amount: money(Math.abs(budget.remaining), ledger.currency),
                              })
                            : null}
                    </Figure>
                    <Figure
                        label={copy.typical}
                        value={figures.typical === null ? "-" : money(figures.typical, ledger.currency)}
                    >
                        {copy.typicalHint}
                    </Figure>
                    <Figure label={copy.entries} value={String(figures.count)}>
                        {copy.allTime({ count: figures.allTime })}
                    </Figure>
                </div>
                <div
                    className={
                        category.parentId === null ? "grid gap-4.5 lg:grid-cols-[minmax(0,1fr)_300px]" : "grid gap-4.5"
                    }
                >
                    <SettingsCard title={copy.last5}>
                        <div className="py-1" style={barColors}>
                            <BarChart
                                aspectRatio={2.4}
                                data={months}
                                label={copy.last5.value}
                                labelForDatum={(_datum, index) => {
                                    const month = figures.months[index];
                                    return month
                                        ? spokenRow(date.month(month.key), [
                                              [copy.spent.value, money(month.amount, ledger.currency)],
                                          ])
                                        : "";
                                }}
                                stacked
                                xDataKey="key"
                                {...chartMotion}
                            >
                                <BarChart.Bar color="chart-2" dataKey="past" />
                                <BarChart.Bar color="chart-1" dataKey="now" />
                                <BarChart.XAxis format={(datum) => date.month(String(datum.key)).slice(0, 3)} />
                                <BarChart.YAxis format={(value) => money(value, ledger.currency)} ticks={3} />
                                <BarChart.Tooltip
                                    className="app-tip"
                                    formatValue={(value) => money(value, ledger.currency)}
                                    formatX={(datum) => date.month(String(datum.key))}
                                    labels={{ now: copy.spent.value, past: copy.spent.value }}
                                />
                            </BarChart>
                        </div>
                    </SettingsCard>
                    {category.parentId === null ? (
                        <SettingsCard title={copy.subcategories}>
                            {children.map((child) => (
                                <Link
                                    className="border-app-rule text-app-body flex min-h-11 items-center gap-2.5 border-t py-3 first:border-t-0"
                                    key={child.localId}
                                    params={{ categoryId: child.localId }}
                                    to="/settings/categories/$categoryId"
                                    viewTransition={viewTransition("push-left")}
                                >
                                    <LookTile look={child} />
                                    <span className="min-w-0 flex-1 font-medium wrap-anywhere">{child.name}</span>
                                    <span className="dash-figure shrink-0 whitespace-nowrap">
                                        {money(childTotal(child.localId), ledger.currency)}
                                    </span>
                                </Link>
                            ))}
                            {children.length > 0 ? (
                                <div className="border-app-rule text-app-muted text-app-label flex min-h-11 items-center justify-between gap-3 border-t py-3">
                                    <span className="min-w-0">{copy.notInSub}</span>
                                    <span className="dash-figure shrink-0 whitespace-nowrap">
                                        {money(unfiled, ledger.currency)}
                                    </span>
                                </div>
                            ) : null}
                            <Button
                                className="text-app-muted h-auto min-h-11 w-full justify-start rounded-none px-0 text-left whitespace-normal"
                                onClick={() => edit({ income: category.income, parentId: category.localId })}
                                size="sm"
                                variant="ghost"
                            >
                                <HugeiconsIcon icon={PlusSignIcon} size={15} />
                                {copy.addSubcategory}
                            </Button>
                        </SettingsCard>
                    ) : null}
                </div>
                <SettingsCard
                    action={
                        <Button
                            render={<Link search={{ category: category.localId }} to="/transactions" />}
                            size="sm"
                            variant="link"
                        >
                            {copy.viewAll}
                        </Button>
                    }
                    footer={
                        <div className="flex w-full justify-between">
                            <span className="dash-figure">
                                {shown.length} / {figures.count}
                            </span>
                            <span className="dash-figure">{money(figures.spent, ledger.currency)}</span>
                        </div>
                    }
                    title={copy.entries}
                >
                    {shown.length === 0 ? (
                        <Empty kind="list" title={copy.noEntries} />
                    ) : (
                        <Table aria-label={copy.entries.value} maxHeight="none">
                            <Table.Header className="in-data-[sticky]:bg-card">
                                <Table.Row>
                                    <Table.Head>{copy.merchant}</Table.Head>
                                    <Table.Head className="max-sm:hidden">{copy.account}</Table.Head>
                                    <Table.Head className="max-sm:hidden">{copy.date}</Table.Head>
                                    <Table.Head align="end">{copy.amount}</Table.Head>
                                </Table.Row>
                            </Table.Header>
                            <Table.Body>
                                {shown.map((row) => (
                                    <Table.Row key={row.id}>
                                        <Table.Cell className="max-w-64 py-2">
                                            <span className="flex min-w-0 flex-col items-start gap-0.5">
                                                <span className="min-w-0 font-medium wrap-anywhere">
                                                    {row.note.trim() || category.name}
                                                </span>
                                                {row.categoryId && row.categoryId !== category.localId ? (
                                                    <span className="text-muted-foreground text-app-caption min-w-0 wrap-anywhere">
                                                        {names.get(row.categoryId)?.name}
                                                    </span>
                                                ) : null}
                                                <span className="text-app-caption text-app-muted wrap-anywhere sm:hidden">
                                                    {row.accountId ? ledger.accounts.get(row.accountId)?.name : null}
                                                    <span className="dash-figure block">{date.day(row.day)}</span>
                                                </span>
                                            </span>
                                        </Table.Cell>
                                        <Table.Cell className="text-app-muted wrap-anywhere max-sm:hidden">
                                            {row.accountId ? ledger.accounts.get(row.accountId)?.name : null}
                                        </Table.Cell>
                                        <Table.Cell
                                            className={`${CELL} dash-figure text-muted-foreground max-sm:hidden`}
                                        >
                                            {date.day(row.day)}
                                        </Table.Cell>
                                        <Table.Cell align="end" className={`${CELL} dash-figure font-medium`}>
                                            <span className="text-app-body">{money(row.amount, ledger.currency)}</span>
                                        </Table.Cell>
                                    </Table.Row>
                                ))}
                            </Table.Body>
                        </Table>
                    )}
                </SettingsCard>
            </div>
            <CategoryEditor onClose={() => setEditorOpen(false)} open={editorOpen} target={editing} />
        </>
    );
}
