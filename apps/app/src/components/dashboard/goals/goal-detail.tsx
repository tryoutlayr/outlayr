import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import PencilEdit01Icon from "@hugeicons/core-free-icons/PencilEdit01Icon";
import { Link } from "@tanstack/react-router";
import { Button } from "panelui-web/button";
import { Table } from "panelui-web/table";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Cell, DataTable, MUTED } from "@/components/dashboard/accounts/accounts-ui";
import { Glyph } from "@/components/dashboard/accounts/glyph";
import { accountRows } from "@/components/dashboard/accounts/model";
import { KpiBand, KpiCell, useChartRatio } from "@/components/dashboard/accounts/parts";
import { useMonthShort } from "@/components/dashboard/accounts/worth-chart";
import { useDateFormat, useMonthYear } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { PageBar } from "@/components/dashboard/shell/page-bar";
import { SlotNotFound } from "@/components/slot-error";
import { useNumberLocale } from "@/lib/exchange-locale";
import { viewTransition } from "@/lib/motion";
import { wholePercentFormat } from "@/lib/percent-format";

import { GOAL_CHART_RATIO, GoalChartLegend, GoalChartPlot } from "./chart";
import { useGoalFlows } from "./flow-context";
import { GoalFlowsProvider } from "./goal-flows";
import { averageAdded, neededPerMonth, goalViews, projectedFinish, standingOf } from "./model";
import type { MonthAdded, Contribution, GoalChart, GoalView, PacePlan } from "./model";
import { GoalBar, GoalMenu, GoalTile, PaceBadge, ReachedBadge, useGoalMoney } from "./parts";
import { Pace, Section, useGoalDetail } from "./shared";

function useGoalView(goalId: string) {
    const { ledger, overview } = useDashboard();
    return (
        goalViews(ledger, accountRows(ledger, overview)).find(
            (each) => each.id.toLowerCase() === goalId.toLowerCase()
        ) ?? null
    );
}

function DetailBar({ view }: { view: GoalView }) {
    const copy = useIntlayer("dashboard-goals");
    const { back, detail, menu } = copy;
    const { open } = useGoalFlows();
    const monthYear = useMonthYear();
    const { reached } = view.progress;
    const note = view.targetDay
        ? `${view.account.name}, ${detail.byMonth({ month: monthYear(view.targetDay) }).value}`
        : view.account.name;
    return (
        <PageBar
            leading={
                <>
                    <Button
                        aria-label={back.value}
                        className="text-muted-foreground size-7.5"
                        nativeButton={false}
                        render={
                            <Link
                                search={{ goal: view.id }}
                                to="/goals"
                                viewTransition={viewTransition("push-left", { back: true })}
                            />
                        }
                        size="icon"
                        variant="outline"
                    >
                        <Glyph icon={ArrowLeft01Icon} size={16} />
                    </Button>
                    <GoalTile reached={reached} />
                </>
            }
            subline={note}
            title={view.name}
        >
            {reached ? <ReachedBadge /> : <PaceBadge standing={standingOf(view)} />}
            <Button onClick={() => open({ goalId: view.id, kind: "edit" })} variant="outline">
                <Glyph icon={PencilEdit01Icon} className="text-muted-foreground" size={16} />
                {menu.edit}
            </Button>
            {reached ? null : (
                <Button className="max-sm:hidden" onClick={() => open({ goalId: view.id, kind: "add" })}>
                    <Glyph icon={Add01Icon} size={16} />
                    {menu.addMoney}
                </Button>
            )}
            <GoalMenu view={view} />
        </PageBar>
    );
}

function Fact({ children, label }: { children: ReactNode; label: ReactNode }) {
    return (
        <div className="text-app-label flex min-h-9 items-center gap-3 border-b last:border-0">
            <dt className="text-muted-foreground min-w-0">{label}</dt>
            <dd className="ms-auto flex min-w-0 items-center justify-end gap-2 text-end">{children}</dd>
        </div>
    );
}

function SummaryKpis({ view }: { view: GoalView }) {
    const copy = useIntlayer("dashboard-goals");
    const { ledger } = useDashboard();
    const format = useGoalMoney();
    const percent = wholePercentFormat(useNumberLocale());
    const monthYear = useMonthYear();
    const { reached } = view.progress;
    const expected = view.progress.standing?.expected;
    const even = expected !== undefined && view.target > 0 ? expected / view.target : null;
    const needed = neededPerMonth(ledger, view);
    const projection = projectedFinish(ledger, view);
    const finish = projection?.day;
    const late = projection?.lateMonths ?? 0;
    let paceNote: ReactNode = view.targetDay ? copy.panel.onTarget : null;
    if (late > 0) {
        paceNote = copy.panel.lateMonths({ count: late });
    }
    return (
        <KpiBand>
            <KpiCell color={MUTED} label={copy.columns.saved} value={format(view.saved, view.savedCurrency)}>
                <span className="flex w-full min-w-0 items-center gap-2">
                    {view.comparable ? (
                        <GoalBar
                            tone="income"
                            className="min-w-0 flex-1"
                            even={even}
                            reached={reached}
                            value={view.progress.fraction}
                        />
                    ) : (
                        <span className="flex-1" />
                    )}
                    {view.comparable ? (
                        <span className="dash-figure text-muted-foreground text-app-caption">
                            {percent(view.progress.fraction)}
                        </span>
                    ) : null}
                </span>
            </KpiCell>
            <KpiCell
                color={MUTED}
                label={copy.panel.neededAMonth}
                value={needed === null ? "–" : format(needed, ledger.currency)}
            >
                <span className="text-muted-foreground text-app-label truncate">
                    {view.savedCurrency === view.targetCurrency
                        ? copy.panel.toGo({ amount: format(view.progress.remaining, view.savedCurrency) })
                        : copy.kpi.noRate}
                </span>
            </KpiCell>
            <KpiCell
                color={MUTED}
                label={copy.columns.projected}
                quiet={!finish}
                value={finish ? monthYear(finish) : "–"}
            >
                <span className={late > 0 ? "text-app-spend text-app-label" : "text-muted-foreground text-app-label"}>
                    {paceNote}
                </span>
            </KpiCell>
        </KpiBand>
    );
}

function ChartSection({ chart, plan, view }: { chart: GoalChart; plan: PacePlan | null; view: GoalView }) {
    const copy = useIntlayer("dashboard-goals");
    const { ledger } = useDashboard();
    const format = useGoalMoney();
    const monthYear = useMonthYear();
    const ratio = useChartRatio(GOAL_CHART_RATIO);
    const { reached } = view.progress;
    const current = plan?.scenarios[0] ?? null;
    const atRate =
        plan !== null && current !== null && current.finishDay !== null && plan.average > 0
            ? copy.panel.atRate({
                  amount: format(plan.average, ledger.currency),
                  month: monthYear(current.finishDay),
              })
            : null;
    return (
        <Section
            right={reached ? copy.chart.reachedNote : atRate}
            title={reached ? copy.chart.reachedTitle : copy.chart.title}
        >
            <GoalChartPlot chart={chart} ratio={ratio} view={view} />
            {reached ? null : (
                <div className="mt-2">
                    <GoalChartLegend projected={chart.projectedDay} />
                </div>
            )}
        </Section>
    );
}

function ContributionsTable({ rows, view }: { rows: readonly Contribution[]; view: GoalView }) {
    const { ledger } = useDashboard();
    const copy = useIntlayer("dashboard-goals");
    const format = useGoalMoney();
    const date = useDateFormat();
    const monthYear = useMonthYear();
    const short = useMonthShort();
    const { currency } = view.account;
    const total = rows.reduce((sum, row) => sum + row.added, 0);
    const since =
        view.startDay.slice(0, 4) === ledger.today.slice(0, 4) ? short(view.startDay) : monthYear(view.startDay);
    return (
        <Section
            right={rows.length > 0 ? copy.contributions.since({ amount: format(total, currency), month: since }) : null}
            title={copy.contributions.title}
        >
            {rows.length === 0 ? (
                <p className="text-muted-foreground text-app-label py-2">
                    {copy.contributions.none({ date: date.full(view.startDay) })}
                </p>
            ) : (
                <div className="@max-[33rem]:[&_table]:block @max-[33rem]:[&_tbody]:block @max-[33rem]:[&_tbody_tr]:grid @max-[33rem]:[&_tbody_tr]:grid-cols-[minmax(0,1fr)_auto] @max-[33rem]:[&_tbody_tr]:gap-1 @max-[33rem]:[&_tbody_tr]:py-2 @max-[33rem]:[&_td]:h-auto @max-[33rem]:[&_td]:px-0 @max-[33rem]:[&_thead]:sr-only">
                    <DataTable
                        head={[copy.columns.date, copy.columns.from, copy.columns.added, copy.columns.balance]}
                        numbers={1}
                    >
                        {rows.map((row) => (
                            <Table.Row key={row.id}>
                                <Cell className="dash-figure text-muted-foreground text-app-label">
                                    {date.day(row.day)}
                                </Cell>
                                <Cell className="text-muted-foreground text-app-label max-w-55 wrap-anywhere whitespace-normal! @max-[33rem]:col-start-1 @max-[33rem]:row-start-2">
                                    {row.from}
                                </Cell>
                                <Cell className="text-app-label" figure>
                                    <span className="text-app-income">{format(row.added, currency, "always")}</span>
                                </Cell>
                                <Cell className="text-app-body font-medium" figure>
                                    {format(row.balance, currency)}
                                </Cell>
                            </Table.Row>
                        ))}
                    </DataTable>
                </div>
            )}
        </Section>
    );
}

function MonthlyTable({ months, view }: { months: readonly MonthAdded[]; view: GoalView }) {
    const copy = useIntlayer("dashboard-goals");
    const format = useGoalMoney();
    const monthYear = useMonthYear();
    return (
        <Section
            right={
                <>
                    {copy.monthly.average} {format(averageAdded(months), view.account.currency)}
                </>
            }
            title={copy.monthly.title}
        >
            <DataTable head={[copy.monthly.month, copy.columns.added]} numbers={0}>
                {months.toReversed().map((month) => (
                    <Table.Row key={month.month}>
                        <Cell
                            className={`text-app-label ${month.current ? "text-foreground font-medium" : "text-muted-foreground"}`}
                        >
                            {monthYear(`${month.month}-15`)}
                        </Cell>
                        <Cell className={`dash-figure text-app-label text-end ${month.current ? "font-medium" : ""}`}>
                            {format(month.added, view.account.currency)}
                        </Cell>
                    </Table.Row>
                ))}
            </DataTable>
        </Section>
    );
}

function GoalFacts({ view }: { view: GoalView }) {
    const copy = useIntlayer("dashboard-goals");
    const { ledger } = useDashboard();
    const format = useGoalMoney();
    const percent = wholePercentFormat(useNumberLocale());
    const monthYear = useMonthYear();
    const { reached } = view.progress;
    const monthly = neededPerMonth(ledger, view);
    return (
        <Section title={copy.columns.goal}>
            <dl className="flex flex-col">
                <Fact label={copy.dialog.account}>
                    <span className="truncate">{view.account.name}</span>
                </Fact>
                <Fact label={copy.columns.target}>
                    <span className="dash-figure">{format(view.target, view.targetCurrency)}</span>
                </Fact>
                <Fact label={copy.panel.started}>
                    <span className="dash-figure">{monthYear(view.startDay)}</span>
                </Fact>
                <Fact label={copy.columns.due}>
                    <span className="dash-figure">
                        {view.targetDay === null ? copy.panel.noDate : monthYear(view.targetDay)}
                    </span>
                </Fact>
                <Fact label={copy.columns.standing}>
                    {reached ? <ReachedBadge /> : <PaceBadge standing={standingOf(view)} />}
                </Fact>
                <Fact label={copy.columns.progress}>
                    <span className="dash-figure">
                        {view.comparable ? percent(view.progress.fraction) : format(view.saved, view.savedCurrency)}
                    </span>
                </Fact>
            </dl>
            {view.targetDay === null ? null : (
                <p className="text-muted-foreground text-app-caption mt-2">
                    {copy.detail.byMonth({ month: monthYear(view.targetDay) })}
                    {" · "}
                    {copy.kpi.monthly}{" "}
                    <b className="dash-figure text-foreground font-medium">
                        {monthly === null ? "–" : format(monthly, ledger.currency)}
                    </b>
                </p>
            )}
        </Section>
    );
}

function NotFound() {
    const { back, detail, title } = useIntlayer("dashboard-goals");
    return (
        <main className="min-w-0 px-4 pb-5 sm:px-6">
            <PageBar title={title} />
            <SlotNotFound
                back="/goals"
                label={back}
                title={detail.notFound}
                viewTransition={viewTransition("push-left", { back: true })}
            />
        </main>
    );
}

function DetailPage({ goalId }: { goalId: string }) {
    const copy = useIntlayer("dashboard-goals");
    const { open } = useGoalFlows();
    const view = useGoalView(goalId);
    const detail = useGoalDetail(view);
    if (!view || !detail) {
        return <NotFound />;
    }
    const { chart, plan, rows } = detail;
    return (
        <main className="@container flex min-h-dvh min-w-0 flex-col px-4 pb-5 sm:px-6">
            <DetailBar view={view} />
            <div className="app-rise-in flex min-w-0 flex-col gap-4.5">
                <SummaryKpis view={view} />
                <div className="grid min-w-0 gap-4.5 @min-[64rem]:grid-cols-[1.9fr_1fr]">
                    <div className="flex min-w-0 flex-col">
                        {chart === null ? (
                            <Section title={copy.panel.savedOverTime}>
                                <p className="text-muted-foreground text-app-label py-2">{copy.chart.noRate}</p>
                            </Section>
                        ) : (
                            <ChartSection chart={chart} plan={plan} view={view} />
                        )}
                        <ContributionsTable rows={rows} view={view} />
                        {view.progress.reached ? null : (
                            <Button
                                className="mt-4 w-full sm:hidden"
                                onClick={() => open({ goalId: view.id, kind: "add" })}
                            >
                                <Glyph icon={Add01Icon} size={16} />
                                {copy.menu.addMoney}
                            </Button>
                        )}
                    </div>
                    <div className="flex min-w-0 flex-col">
                        <GoalFacts view={view} />
                        {plan === null ? null : <Pace plan={plan} />}
                        <MonthlyTable months={detail.added} view={view} />
                    </div>
                </div>
            </div>
        </main>
    );
}

export function GoalDetail({ goalId }: { goalId: string }) {
    return (
        <GoalFlowsProvider>
            <DetailPage goalId={goalId} />
        </GoalFlowsProvider>
    );
}
