import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import { decimalsFor } from "@outlayr/money/currency";
import { useOnChange } from "@outlayr/shared/lifecycle";
import { Button } from "panelui-web/button";
import { Frame } from "panelui-web/frame";
import { Table } from "panelui-web/table";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { DataTable, MUTED } from "@/components/dashboard/accounts/accounts-ui";
import { Glyph } from "@/components/dashboard/accounts/glyph";
import { accountRows } from "@/components/dashboard/accounts/model";
import { KpiBand, KpiCell } from "@/components/dashboard/accounts/parts";
import { useMonthShort } from "@/components/dashboard/accounts/worth-chart";
import { Empty } from "@/components/dashboard/home/empty";
import { useMonthYear } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { PageBar } from "@/components/dashboard/shell/page-bar";
import { useRowsEnter } from "@/components/dashboard/use-rows-enter";
import { useNumberLocale } from "@/lib/exchange-locale";
import { wholePercentFormat } from "@/lib/percent-format";

import { useMonthNames } from "../budgets/parts";
import { useDocked } from "../insights/use-wide";
import { GoalPanel } from "./dock";
import { useGoalFlows } from "./flow-context";
import { GoalFlowsProvider } from "./goal-flows";
import {
    NUDGE_PERCENT,
    activeTotals,
    addedByMonth,
    goalsSummary,
    goalViews,
    lastMonth,
    neededPerMonth,
    nudgePlan,
    projectedFinish,
    riskOrder,
    standingOf,
} from "./model";
import type { GoalsSummary, GoalView, MonthTotal, Projection } from "./model";
import { GoalBar, GoalMenu, GoalTile, PaceBadge, ReachedBadge, useGoalMoney } from "./parts";
import { goalFor } from "./search";
import type { GoalsSearch, SetGoalsSearch } from "./search";

const PERCENT = 100;
const CHART_HEIGHT = 112;

// The group headings span seven columns. Collapse hidden cells without creating phantom columns.
const NARROW =
    "@max-[25rem]:[&_tr>:nth-child(3)]:invisible @max-[25rem]:[&_tr>:nth-child(3)]:w-0! @max-[25rem]:[&_tr>:nth-child(3)]:p-0 @max-[25rem]:[&_tr>:nth-child(3)]:overflow-hidden @max-[56rem]:[&_tr>:is(:nth-child(4),:nth-child(5))]:invisible @max-[56rem]:[&_tr>:is(:nth-child(4),:nth-child(5))]:w-0! @max-[56rem]:[&_tr>:is(:nth-child(4),:nth-child(5))]:p-0 @max-[56rem]:[&_tr>:is(:nth-child(4),:nth-child(5))]:overflow-hidden @max-[40rem]:[&_tr>:is(:nth-child(2),:nth-child(6))]:invisible @max-[40rem]:[&_tr>:is(:nth-child(2),:nth-child(6))]:w-0! @max-[40rem]:[&_tr>:is(:nth-child(2),:nth-child(6))]:p-0 @max-[40rem]:[&_tr>:is(:nth-child(2),:nth-child(6))]:overflow-hidden";

const ROW = "group relative hover:bg-app-hover aria-selected:bg-app-tint/10";

/** Back to the row that opened the panel, or the list itself when a direct link has no row to start from. */
function openerOf(id: string | null) {
    const target =
        id === null ? null : document.querySelector<HTMLElement>(`[data-recurring-opener="${CSS.escape(id)}"]`);
    return target ?? document.querySelector<HTMLElement>("[data-goals-list]");
}

// A pseudo-element on a table row lays out as an extra cell in Chrome, so the edge lives on the first cell.
const FIRST =
    "max-w-60 group-aria-selected:shadow-[inset_2px_0_0_var(--color-app-tint)] rtl:group-aria-selected:shadow-[inset_-2px_0_0_var(--color-app-tint)]";

const NAME =
    "flex w-full min-w-0 items-center gap-2.5 text-start text-app-body font-medium outline-none after:absolute after:inset-0 focus-visible:underline";

function useGoalsModel() {
    const { ledger, overview } = useDashboard();
    const views = goalViews(ledger, accountRows(ledger, overview));
    const summary = goalsSummary(ledger, views);
    const active = riskOrder(summary.active);
    return {
        active,
        added: addedByMonth(ledger, active),
        last: lastMonth(ledger),
        reached: summary.reached,
        summary,
    };
}

const quiet = (children: ReactNode) => (
    <span className="text-muted-foreground text-app-label min-w-0 truncate leading-5">{children}</span>
);

function Kpis({ income, summary }: { income: number; summary: GoalsSummary }) {
    const copy = useIntlayer("dashboard-goals");
    const { ledger } = useDashboard();
    const format = useGoalMoney();
    const percent = wholePercentFormat(useNumberLocale());
    const { active, monthly, partial, toGo } = summary;
    const totals = activeTotals(ledger, active);
    const savedShare =
        totals.saved !== null && totals.target !== null && totals.target > 0 ? totals.saved / totals.target : 0;
    const incomeShare = income > 0 ? monthly / income : 0;
    let monthlyNote: ReactNode = quiet(copy.kpi.noIncome);
    if (income > 0) {
        monthlyNote = (
            <span className="flex min-w-0 items-center gap-1.5">
                <b className="dash-figure text-foreground font-medium">{percent(incomeShare)}</b>
                {quiet(copy.kpi.ofIncome)}
            </span>
        );
    }
    if (partial) {
        monthlyNote = quiet(copy.kpi.noRate);
    }
    let activeNote: ReactNode = quiet(copy.kpi.active({ count: String(active.length) }));
    if (active.length === 1) {
        activeNote = quiet(copy.kpi.activeOne);
    } else if (active.length === 0) {
        activeNote = quiet(copy.kpi.activeNone);
    }
    return (
        <KpiBand>
            <KpiCell
                color={MUTED}
                label={copy.columns.saved}
                value={partial || totals.saved === null ? "–" : format(totals.saved, ledger.currency)}
            >
                {partial ? (
                    quiet(copy.kpi.noRate)
                ) : (
                    <span className="flex w-full min-w-0 items-center gap-2">
                        <GoalBar tone="income" className="min-w-0 flex-1" reached={false} value={savedShare} />
                        <span className="dash-figure text-muted-foreground text-app-caption">
                            {percent(savedShare)}
                        </span>
                    </span>
                )}
            </KpiCell>
            <KpiCell color={MUTED} label={copy.kpi.toGo} value={format(toGo, ledger.currency)}>
                {partial ? quiet(copy.kpi.noRate) : activeNote}
            </KpiCell>
            <KpiCell color={MUTED} label={copy.kpi.monthly} value={format(monthly, ledger.currency)}>
                <span className="flex w-full min-w-0 items-center gap-2">
                    <GoalBar tone="income" className="w-14 shrink-0" reached={false} value={incomeShare} />
                    {monthlyNote}
                </span>
            </KpiCell>
        </KpiBand>
    );
}

function AddedChart({
    months,
    last,
    partial,
    summary,
}: {
    months: readonly MonthTotal[];
    last: ReturnType<typeof lastMonth>;
    partial: boolean;
    summary: GoalsSummary;
}) {
    const copy = useIntlayer("dashboard-goals");
    const { ledger } = useDashboard();
    const format = useGoalMoney();
    const short = useMonthShort();
    const monthYear = useMonthYear();
    const names = useMonthNames();
    const { monthly: needed, partial: targetPartial } = summary;
    const free = last.kept - needed;
    const top = Math.max(needed, ...months.map((month) => month.added), 1);
    const item = "text-muted-foreground text-app-label flex items-center gap-1.5 whitespace-nowrap";
    return (
        <Frame className="min-w-0">
            <Frame.Header className="max-sm:grid-cols-[minmax(0,1fr)]!">
                <Frame.Title as="h2" className="min-w-0">
                    {copy.monthly.all}
                </Frame.Title>
                <Frame.Action className="row-span-1 self-center justify-self-end max-sm:col-start-1 max-sm:row-start-2 max-sm:mt-2 max-sm:justify-self-start">
                    <span className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
                        <span className={item}>
                            <i aria-hidden className="border-app-ink/60 block w-3.5 border-t border-dashed" />
                            {copy.monthly.needed({ amount: format(needed, ledger.currency) })}
                        </span>
                    </span>
                </Frame.Action>
            </Frame.Header>
            <Frame.Panel className="px-4 pt-2 pb-3">
                <div className="relative flex items-end gap-2" style={{ height: CHART_HEIGHT }}>
                    {months.map((month) => (
                        <span className="flex h-full min-w-0 flex-1 items-end" key={month.month}>
                            <i
                                aria-hidden
                                className={`bg-app-income block w-full rounded-t-xs ${month.current ? "" : "opacity-45"}`}
                                style={{
                                    height: `${Math.max((month.added / top) * PERCENT, month.added > 0 ? 2 : 0)}%`,
                                }}
                                title={format(month.added, ledger.currency)}
                            />
                            <span className="sr-only">
                                {monthYear(`${month.month}-15`)}: {format(month.added, ledger.currency)}
                            </span>
                        </span>
                    ))}
                    {needed > 0 ? (
                        <i
                            aria-hidden
                            className="border-app-ink/60 pointer-events-none absolute inset-x-0 border-t border-dashed"
                            style={{ bottom: `${(needed / top) * PERCENT}%` }}
                        />
                    ) : null}
                </div>
                <div className="mt-1.5 flex gap-2">
                    {months.map((month) => (
                        <span
                            className={`dash-figure text-app-micro min-w-0 flex-1 text-center ${month.current ? "text-foreground" : "text-muted-foreground"}`}
                            key={month.month}
                        >
                            {short(`${month.month}-15`).slice(0, 1)}
                        </span>
                    ))}
                </div>
                {partial || targetPartial ? (
                    <p className="text-muted-foreground text-app-caption mt-1.5">{copy.monthly.noRate}</p>
                ) : null}
                <details className="text-app-label mt-3 border-t pt-3">
                    <summary className="cursor-pointer font-medium">
                        {copy.panel.capacity}
                        <span className="text-muted-foreground ms-2 font-normal">
                            {copy.panel.neededKept({
                                needed: format(needed, ledger.currency),
                                kept: format(last.kept, ledger.currency),
                                month: names.month(last.month),
                            })}
                        </span>
                    </summary>
                    {targetPartial ? null : (
                        <p className="mt-2">
                            {free >= 0 ? (
                                <>
                                    {copy.panel.free}{" "}
                                    <span className="dash-figure text-app-income">{format(free, ledger.currency)}</span>
                                </>
                            ) : (
                                copy.panel.short({ amount: format(-free, ledger.currency) })
                            )}
                        </p>
                    )}
                    <dl className="mt-2">
                        {summary.needs.map(({ account, monthly }) => (
                            <div key={account.id} className="flex items-center justify-between gap-3 border-t py-2">
                                <dt className="min-w-0 wrap-anywhere">{account.name}</dt>
                                <dd className="dash-figure shrink-0">
                                    {monthly === 0 ? copy.panel.none : format(monthly, ledger.currency)}
                                </dd>
                            </div>
                        ))}
                    </dl>
                </details>
            </Frame.Panel>
        </Frame>
    );
}

function FeaturedGoal({ onOpen, view }: { onOpen: () => void; view: GoalView }) {
    const copy = useIntlayer("dashboard-goals");
    const { ledger } = useDashboard();
    const format = useGoalMoney();
    const monthYear = useMonthYear();
    const { open } = useGoalFlows();
    const { reached } = view.progress;
    const monthly = neededPerMonth(ledger, view);
    const remaining = view.savedCurrency === view.targetCurrency ? view.progress.remaining : null;
    return (
        <Frame className="min-w-0">
            <Frame.Header className="flex! flex-wrap items-center justify-between gap-2">
                <Frame.Title as="h2" className="flex min-w-0 items-center gap-2.5">
                    <GoalTile reached={reached} />
                    <button
                        className="min-w-0 text-start wrap-anywhere whitespace-normal outline-none focus-visible:underline"
                        data-recurring-opener={view.id}
                        onClick={onOpen}
                        type="button"
                    >
                        {view.name}
                    </button>
                </Frame.Title>
                <Frame.Action>{reached ? <ReachedBadge /> : <PaceBadge standing={standingOf(view)} />}</Frame.Action>
            </Frame.Header>
            <Frame.Panel className="flex flex-col gap-3 px-5 pb-4">
                <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <span className="dash-figure text-app-figure font-semibold">
                        {format(view.saved, view.savedCurrency)}
                    </span>
                    <span className="text-muted-foreground text-app-label">
                        {copy.detail.ofTarget({ amount: format(view.target, view.targetCurrency) })}
                    </span>
                </p>
                {view.comparable ? <GoalBar tone="income" reached={reached} value={view.progress.fraction} /> : null}
                <dl className="text-app-label grid grid-cols-2 gap-3">
                    <div className="min-w-0">
                        <dt className="text-muted-foreground text-app-caption">{copy.kpi.toGo}</dt>
                        <dd className="dash-figure mt-0.5 font-medium">
                            {remaining === null ? "–" : format(remaining, view.savedCurrency)}
                        </dd>
                    </div>
                    <div className="min-w-0">
                        <dt className="text-muted-foreground text-app-caption">{copy.columns.due}</dt>
                        <dd className="dash-figure mt-0.5 font-medium">
                            {view.targetDay === null ? copy.panel.noDate : monthYear(view.targetDay)}
                        </dd>
                    </div>
                </dl>
                {monthly === null ? null : (
                    <p className="text-muted-foreground text-app-label">
                        {copy.panel.neededAMonth}{" "}
                        <b className="dash-figure text-foreground font-medium">{format(monthly, ledger.currency)}</b>
                    </p>
                )}
                {reached ? null : (
                    <Button className="w-full" onClick={() => open({ goalId: view.id, kind: "add" })} variant="outline">
                        <Glyph icon={Add01Icon} size={15} />
                        {copy.menu.addMoney}
                    </Button>
                )}
            </Frame.Panel>
        </Frame>
    );
}

function ActiveGroup({ active }: { active: readonly GoalView[] }) {
    const copy = useIntlayer("dashboard-goals");
    const { ledger } = useDashboard();
    const format = useGoalMoney();
    const { saved, target } = activeTotals(ledger, active);
    return (
        <Table.Row className="bg-muted/40 hover:bg-muted/40">
            <Table.Cell colSpan={7}>
                <div className="text-app-label flex min-h-8 flex-wrap items-center gap-2">
                    <span className="font-medium">{copy.sections.active}</span>
                    <span className="dash-figure text-muted-foreground font-normal">{active.length}</span>
                    <span className="ms-auto flex items-center gap-4">
                        <span className="dash-figure font-medium">
                            {saved === null ? "–" : format(saved, ledger.currency)}
                        </span>
                        <span className="dash-figure text-muted-foreground font-normal">
                            {target === null ? "–" : format(target, ledger.currency)}
                        </span>
                    </span>
                </div>
            </Table.Cell>
        </Table.Row>
    );
}

function ReachedGroup({
    expanded,
    onToggle,
    reached,
    selected,
}: {
    expanded: boolean;
    onToggle: () => void;
    reached: readonly GoalView[];
    selected: boolean;
}) {
    const copy = useIntlayer("dashboard-goals");
    const { ledger } = useDashboard();
    const format = useGoalMoney();
    const names = reached.map((view) => view.name).join(", ");
    // A shared account counts once, as the active group does.
    const total = reached.every((view) => view.savedCurrency === ledger.currency)
        ? [...new Map(reached.map((view) => [view.account.id, view.saved])).values()].reduce(
              (sum, value) => sum + value,
              0
          )
        : null;
    return (
        <Table.Row aria-selected={selected} className="bg-muted/40 hover:bg-muted/40">
            <Table.Cell colSpan={7}>
                <button
                    aria-expanded={expanded}
                    className="text-app-label flex h-8 w-full min-w-0 items-center gap-2 text-start font-medium"
                    onClick={onToggle}
                    type="button"
                >
                    <Glyph icon={expanded ? ArrowDown01Icon : ArrowRight01Icon} size={16} />
                    {copy.sections.reached}
                    <span className="dash-figure text-muted-foreground font-normal">{reached.length}</span>
                    <span className="text-muted-foreground min-w-0 truncate font-normal">{names}</span>
                    {total === null ? null : (
                        <span className="dash-figure ms-auto font-normal">{format(total, ledger.currency)}</span>
                    )}
                </button>
            </Table.Cell>
        </Table.Row>
    );
}

function GoalRow({
    onOpen,
    projection,
    selected,
    view,
}: {
    onOpen: () => void;
    projection: Projection | null;
    selected: boolean;
    view: GoalView;
}) {
    const copy = useIntlayer("dashboard-goals");
    const { ledger } = useDashboard();
    const monthYear = useMonthYear();
    const format = useGoalMoney();
    const percent = wholePercentFormat(useNumberLocale());
    const monthly = neededPerMonth(ledger, view);
    const { reached } = view.progress;
    const expected = view.progress.standing?.expected;
    const even = expected !== undefined && view.target > 0 ? expected / view.target : null;
    const due = view.targetDay ? monthYear(view.targetDay) : copy.panel.noDate;
    return (
        <Table.Row aria-selected={selected} className={ROW}>
            <Table.Cell className={FIRST}>
                <button
                    aria-current={selected ? "true" : undefined}
                    className={NAME}
                    data-recurring-opener={view.id}
                    onClick={onOpen}
                    type="button"
                >
                    <GoalTile reached={reached} />
                    <span className="min-w-0 flex-1">
                        <b className="block font-medium wrap-anywhere whitespace-normal">{view.name}</b>
                        <small className="text-muted-foreground text-app-caption block wrap-anywhere whitespace-normal">
                            {view.account.name}
                        </small>
                        <span className="dash-figure text-app-label block @min-[25rem]:hidden">
                            {format(view.saved, view.savedCurrency)}
                        </span>
                        <span className="mt-1 flex flex-wrap items-center gap-x-1 gap-y-0.5 @min-[40rem]:hidden">
                            {view.comparable ? (
                                <GoalBar
                                    tone="income"
                                    className="min-w-8 flex-1"
                                    even={even}
                                    reached={reached}
                                    value={view.progress.fraction}
                                />
                            ) : null}
                            <span className="dash-figure text-muted-foreground text-app-caption flex-none">
                                {view.comparable ? percent(view.progress.fraction) : null}
                            </span>
                            <span className="dash-figure text-muted-foreground text-app-caption w-full whitespace-normal">
                                {due}
                            </span>
                        </span>
                    </span>
                </button>
            </Table.Cell>
            <Table.Cell className="w-44">
                {view.comparable ? (
                    <span className="flex items-center gap-2.5">
                        <GoalBar
                            tone="income"
                            className="w-24"
                            even={even}
                            reached={reached}
                            value={view.progress.fraction}
                        />
                        <span className="dash-figure text-muted-foreground text-app-label w-9 text-end">
                            {percent(view.progress.fraction)}
                        </span>
                    </span>
                ) : null}
            </Table.Cell>
            <Table.Cell className="dash-figure text-app-label w-28 text-end font-medium whitespace-nowrap">
                {format(view.saved, view.savedCurrency)}
            </Table.Cell>
            <Table.Cell className="dash-figure text-muted-foreground text-app-label w-28 text-end whitespace-nowrap">
                {format(view.target, view.targetCurrency)}
            </Table.Cell>
            <Table.Cell className="dash-figure text-muted-foreground text-app-label w-28 text-end whitespace-nowrap">
                {monthly === null ? "–" : format(monthly, ledger.currency)}
            </Table.Cell>
            <Table.Cell className="w-32 text-end">
                <span className="dash-figure text-muted-foreground text-app-caption block whitespace-nowrap">
                    {due}
                </span>
                {projection === null ? null : (
                    <span className="text-app-micro mt-0.5 flex items-center justify-end gap-1 whitespace-nowrap">
                        <i
                            aria-hidden
                            className={`block size-1.5 rotate-45 rounded-xs ${projection.lateMonths > 0 ? "bg-app-spend" : "bg-muted-foreground"}`}
                        />
                        <span
                            aria-hidden
                            className={projection.lateMonths > 0 ? "text-app-spend" : "text-muted-foreground"}
                        >
                            {monthYear(projection.day)}
                        </span>
                        {projection.lateMonths > 0 ? (
                            <span aria-hidden className="text-app-spend">
                                {copy.panel.lateShort({ count: projection.lateMonths })}
                            </span>
                        ) : null}
                        <span className="sr-only">{copy.chart.projected({ month: monthYear(projection.day) })}</span>
                        {projection.lateMonths > 0 ? (
                            <span className="sr-only">{copy.panel.lateMonths({ count: projection.lateMonths })}</span>
                        ) : null}
                    </span>
                )}
            </Table.Cell>
            <Table.Cell className="w-10">
                <div className="relative flex justify-end">
                    <GoalMenu view={view} />
                </div>
            </Table.Cell>
        </Table.Row>
    );
}

function GoalsTable({
    active,
    expanded,
    onOpen,
    onToggle,
    projections,
    reached,
    selected,
}: {
    active: readonly GoalView[];
    expanded: boolean;
    onOpen: (view: GoalView) => void;
    onToggle: () => void;
    projections: ReadonlyMap<string, Projection | null>;
    reached: readonly GoalView[];
    selected: GoalView | null;
}) {
    const copy = useIntlayer("dashboard-goals");
    const rowsEnter = useRowsEnter();
    const head = [
        copy.columns.goal,
        copy.columns.progress,
        copy.columns.saved,
        copy.columns.target,
        copy.kpi.monthly,
        copy.columns.due,
        "",
    ];
    return (
        <Frame className="mt-4 min-w-0">
            <Frame.Panel className="p-0">
                <div
                    className={`@container flex min-w-0 flex-col [&_table]:table-fixed [&_th:nth-child(2)]:w-44 [&_th:nth-child(3)]:w-28 [&_th:nth-child(4)]:w-28 [&_th:nth-child(5)]:w-28 [&_th:nth-child(6)]:w-32 [&_th:nth-child(7)]:w-10 ${NARROW}`}
                    data-goals-list
                    tabIndex={-1}
                    {...rowsEnter}
                >
                    <DataTable density="comfortable" head={head} numbers={4}>
                        {active.length === 0 ? null : <ActiveGroup active={active} />}
                        {active.map((view) => (
                            <GoalRow
                                key={view.id}
                                onOpen={() => onOpen(view)}
                                projection={projections.get(view.id) ?? null}
                                selected={selected?.id === view.id}
                                view={view}
                            />
                        ))}
                        {reached.length === 0 ? null : (
                            <ReachedGroup
                                expanded={expanded}
                                onToggle={onToggle}
                                reached={reached}
                                selected={selected !== null && !expanded && selected.progress.reached}
                            />
                        )}
                        {expanded
                            ? reached.map((view) => (
                                  <GoalRow
                                      key={view.id}
                                      onOpen={() => onOpen(view)}
                                      projection={null}
                                      selected={selected?.id === view.id}
                                      view={view}
                                  />
                              ))
                            : null}
                    </DataTable>
                </div>
            </Frame.Panel>
        </Frame>
    );
}

function NewGoal() {
    const { newGoal } = useIntlayer("dashboard-goals");
    const { open } = useGoalFlows();
    return (
        <Button data-goal-new onClick={() => open({ kind: "create" })}>
            <Glyph icon={Add01Icon} size={16} />
            {newGoal}
        </Button>
    );
}

function EmptyGoals({ kept, month }: { kept: number; month: string }) {
    const { ledger } = useDashboard();
    const { empty } = useIntlayer("dashboard-goals");
    const format = useGoalMoney();
    const percent = wholePercentFormat(useNumberLocale());
    const names = useMonthNames();
    const nudge = nudgePlan(kept, decimalsFor(ledger.currency));
    return (
        <Empty action={<NewGoal />} body={empty.line} flush kind="panel" title={empty.title}>
            {kept > 0 ? (
                <dl className="flex flex-col border-t">
                    <div className="text-app-label flex min-h-9 flex-wrap items-center justify-between gap-3 border-b">
                        <dt className="text-muted-foreground">{empty.keptIn({ month: names.month(month) })}</dt>
                        <dd className="dash-figure">{format(kept, ledger.currency)}</dd>
                    </div>
                    <div className="text-app-label flex min-h-9 flex-wrap items-center justify-between gap-3 border-b">
                        <dt className="text-muted-foreground">
                            {empty.couldGo({ percent: percent(NUDGE_PERCENT / PERCENT) })}
                        </dt>
                        <dd className="dash-figure text-app-income">
                            {empty.putAway({ amount: format(nudge.monthly, ledger.currency) })}
                        </dd>
                    </div>
                    <div className="text-app-label flex min-h-9 flex-wrap items-center justify-between gap-3">
                        <dt className="text-muted-foreground">{empty.inYear}</dt>
                        <dd className="dash-figure">{format(nudge.year, ledger.currency)}</dd>
                    </div>
                </dl>
            ) : (
                <FirstGoalBars />
            )}
        </Empty>
    );
}

const FIRST_GOAL_BARS = ["h-10", "h-16", "h-7", "h-20", "h-12", "h-24", "h-9", "h-14"] as const;

/** First run with nothing to project from: a still sketch of the chart goals will fill, not a loading look. */
function FirstGoalBars() {
    return (
        <div aria-hidden className="flex h-24 max-w-96 items-end gap-1.5">
            {FIRST_GOAL_BARS.map((height) => (
                <span className={`border-app-ghost rounded-t-app-sm flex-1 border-x border-t ${height}`} key={height} />
            ))}
        </div>
    );
}

function GoalsBody({ search, setSearch }: { search: GoalsSearch; setSearch: SetGoalsSearch }) {
    const copy = useIntlayer("dashboard-goals");
    const { ledger } = useDashboard();
    const docked = useDocked();
    const [expanded, setExpanded] = useState(false);
    const [step, setStep] = useState<{ dir: "next" | "prev"; id: string } | undefined>(undefined);
    const model = useGoalsModel();
    const { active, added, last, reached, summary } = model;
    const all = [...active, ...reached];
    const selected = goalFor(all, search.goal);
    const [featured] = active;

    // A goal deleted while open leaves its id in the URL; clear it so the next visit starts from the list.
    useOnChange([selected?.id], () => {
        if (search.goal !== undefined && goalFor(all, search.goal) === null) {
            setStep(undefined);
            setSearch({ goal: null }, { replace: true });
        }
    });

    const showReached = expanded || selected?.progress.reached === true;
    const rows = showReached ? all : active;
    const index = selected === null ? -1 : rows.findIndex((view) => view.id === selected.id);
    const projections = new Map(active.map((view) => [view.id, projectedFinish(ledger, view)]));
    const empty = all.length === 0;

    const openRow = (view: GoalView) => {
        setStep(undefined);
        setSearch({ goal: view.id });
    };
    const stepPanel = (by: 1 | -1) => {
        if (rows.length < 2 || index === -1) {
            return;
        }
        const next = rows[(index + by + rows.length) % rows.length];
        if (next === undefined) {
            return;
        }
        // Leaving a reached goal opened by link would otherwise hide its group and drop it from the steps.
        if (selected?.progress.reached) {
            setExpanded(true);
        }
        setStep({ dir: by === 1 ? "next" : "prev", id: next.id });
        setSearch({ goal: next.id }, { replace: true });
    };
    const closePanel = () => {
        if (selected?.progress.reached) {
            setExpanded(true);
        }
        setStep(undefined);
        setSearch({ goal: null });
        // The sheet holds the page inert until it unmounts, so it returns focus itself; the dock is already clear.
        if (docked) {
            openerOf(selected?.id ?? null)?.focus();
        }
    };
    const position = index === -1 ? null : copy.panel.position({ at: String(index + 1), total: String(rows.length) });
    return (
        <main className="flex min-h-dvh min-w-0 items-start gap-4.5 px-4 pb-6 sm:px-6">
            <div className="@container flex min-h-dvh min-w-0 flex-1 flex-col">
                <PageBar title={copy.title}>{empty ? null : <NewGoal />}</PageBar>
                {empty ? (
                    <EmptyGoals kept={last.kept} month={last.month} />
                ) : (
                    <>
                        <Kpis income={last.income} summary={summary} />
                        <GoalsTable
                            active={active}
                            expanded={showReached}
                            onOpen={openRow}
                            onToggle={() => {
                                if (showReached && selected?.progress.reached === true) {
                                    setSearch({ goal: null });
                                }
                                setExpanded(!showReached);
                            }}
                            projections={projections}
                            reached={reached}
                            selected={selected}
                        />
                        {featured === undefined ? null : (
                            <div className="mt-4 grid min-w-0 gap-4.5 @min-[64rem]:grid-cols-[1.9fr_1fr]">
                                <AddedChart
                                    months={added.months}
                                    last={last}
                                    partial={added.partial}
                                    summary={summary}
                                />
                                <FeaturedGoal onOpen={() => openRow(featured)} view={featured} />
                            </div>
                        )}
                    </>
                )}
            </div>
            {empty ? null : (
                <GoalPanel
                    docked={docked}
                    onClose={closePanel}
                    onStep={index !== -1 && rows.length > 1 ? stepPanel : null}
                    openerOf={openerOf}
                    position={position}
                    row={selected}
                    step={step !== undefined && step.id === selected?.id ? step.dir : undefined}
                />
            )}
        </main>
    );
}

export function GoalsScreen({ search, setSearch }: { search: GoalsSearch; setSearch: SetGoalsSearch }) {
    return (
        <GoalFlowsProvider>
            <GoalsBody search={search} setSearch={setSearch} />
        </GoalFlowsProvider>
    );
}
