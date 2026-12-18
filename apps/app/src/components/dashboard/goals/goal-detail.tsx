import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { accountRows } from "@/components/dashboard/accounts/model";
import { useDateFormat, useMonthYear } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { PageBar } from "@/components/dashboard/shell/page-bar";
import { Button } from "@/components/ui/button";
import { useNumberLocale } from "@/lib/exchange-locale";
import { daysBetween } from "@/lib/ledger";
import { viewTransition } from "@/lib/motion";
import { wholePercentFormat } from "@/lib/percent-format";
import { cn } from "@/lib/utils";
import { useViewport } from "@/lib/viewport";

import { BalanceChart } from "./chart";
import { ContributionHistory } from "./contributions";
import { netAdditions } from "./detail-model";
import { DeadlineRow, FinishScenarios, FinishStrip } from "./finish-strip";
import { useGoalFlows } from "./flow-context";
import { GoalFlowsProvider } from "./goal-flows";
import { goalViews, neededPerMonth } from "./model";
import type { GoalChart, GoalView, MonthAdded } from "./model";
import { GoalMenu, useGoalMoney } from "./parts";
import {
    GoalMeter,
    GoalStandingText,
    GoalSummary,
    PairRow,
    SectionHead,
    missingRateMessage,
    useGoalDetail,
} from "./shared";
import type { GoalDetailData } from "./shared";

export { GoalDetailSkeleton } from "./skeleton";

interface KpiItem {
    key: string;
    label: string;
    value: string;
}

interface KpiLabels {
    aboveTarget: string;
    dayOne: string;
    days: (count: string) => string;
    neededAMonth: string;
    noRate: string;
    pastDue: string;
    projected: string;
    saved: string;
    standing: string;
    target: string;
    toGo: string;
}

function buildKpis({
    comparable,
    format,
    hasForecast,
    labels,
    monthYear,
    needed,
    overdue,
    pastDue,
    percent,
    projectionDay,
    reached,
    undated,
    view,
}: {
    comparable: boolean;
    format: (amount: number, currency: string) => string;
    hasForecast: boolean;
    labels: KpiLabels;
    monthYear: (day: string) => string;
    needed: number | null;
    overdue: number;
    pastDue: boolean;
    percent: (value: number) => string;
    projectionDay: string | null;
    reached: boolean;
    undated: boolean;
    view: GoalView;
}): KpiItem[] {
    const cells: KpiItem[] = [
        {
            key: "saved",
            label: comparable ? `${labels.saved} · ${percent(view.progress.fraction)}` : labels.saved,
            value: format(view.saved, view.savedCurrency),
        },
    ];
    if (reached) {
        cells.push(
            { key: "target", label: labels.target, value: format(view.target, view.targetCurrency) },
            comparable
                ? {
                      key: "above",
                      label: labels.aboveTarget,
                      value: format(Math.max(0, view.saved - view.target), view.savedCurrency),
                  }
                : { key: "standing", label: labels.standing, value: labels.noRate }
        );
        return cells;
    }
    if (!comparable) {
        cells.push(
            { key: "target", label: labels.target, value: format(view.target, view.targetCurrency) },
            { key: "standing", label: labels.standing, value: labels.noRate }
        );
        return cells;
    }
    if (undated) {
        cells.push(
            {
                key: "toGo",
                label: labels.toGo,
                value: format(view.progress.remaining, view.savedCurrency),
            },
            { key: "target", label: labels.target, value: format(view.target, view.targetCurrency) }
        );
        return cells;
    }
    if (pastDue) {
        cells.push(
            {
                key: "toGo",
                label: labels.toGo,
                value: format(view.progress.remaining, view.savedCurrency),
            },
            {
                key: "pastDue",
                label: labels.pastDue,
                value: overdue === 1 ? labels.dayOne : labels.days(String(overdue)),
            }
        );
        return cells;
    }
    cells.push(
        { key: "toGo", label: labels.toGo, value: format(view.progress.remaining, view.savedCurrency) },
        {
            key: "needed",
            label: labels.neededAMonth,
            value: needed === null ? "–" : format(needed, view.targetCurrency),
        }
    );
    if (hasForecast && projectionDay !== null) {
        cells.push({ key: "projected", label: labels.projected, value: monthYear(projectionDay) });
    }
    return cells;
}

function useGoalViews(goalId: string) {
    const { ledger, overview } = useDashboard();
    const all = goalViews(ledger, accountRows(ledger, overview));
    const view = all.find((each) => each.id.toLowerCase() === goalId.toLowerCase()) ?? null;
    if (view === null) {
        return { others: [], view: null };
    }
    return {
        others: all.filter((each) => each.id !== view.id && each.account.id === view.account.id),
        view,
    };
}

function DetailHeader({ phone, view }: { phone: boolean; view: GoalView }) {
    const copy = useIntlayer("dashboard-goals");
    const { open } = useGoalFlows();
    const { reached } = view.progress;
    return (
        <div className="border-b">
            <PageBar
                leading={
                    <Button
                        aria-label={copy.back.value}
                        className="text-muted-foreground -ms-2"
                        nativeButton={false}
                        render={
                            <Link
                                search={{ goal: view.id }}
                                to="/goals"
                                viewTransition={viewTransition("push-left", { back: true })}
                            />
                        }
                        size="icon"
                        variant="ghost"
                    >
                        <Glyph icon={ArrowLeft01Icon} size={18} />
                    </Button>
                }
                title={view.name}
            >
                {phone ? null : (
                    <>
                        <Button onClick={() => open({ goalId: view.id, kind: "edit" })} variant="outline">
                            {copy.menu.edit}
                        </Button>
                        {reached ? null : (
                            <Button variant="default" onClick={() => open({ goalId: view.id, kind: "add" })}>
                                <Glyph icon={Add01Icon} size={16} />
                                {copy.menu.addMoney}
                            </Button>
                        )}
                    </>
                )}
                <GoalMenu view={view} />
            </PageBar>
        </div>
    );
}

function KpiBand({ cells }: { cells: readonly KpiItem[] }) {
    return (
        <div className="grid min-w-0 grid-cols-2 gap-x-6 gap-y-4 border-b py-5 @min-[40rem]:flex @min-[40rem]:items-stretch @min-[40rem]:gap-0">
            {cells.map((cell, index) => (
                <div
                    className={cn(
                        "min-w-0 @min-[40rem]:flex-1",
                        index > 0 && "@min-[40rem]:border-app-rule @min-[40rem]:border-l @min-[40rem]:pl-6"
                    )}
                    key={cell.key}
                >
                    <div className="text-app-label text-muted-foreground font-medium">{cell.label}</div>
                    <div className="dash-figure text-app-figure mt-1.5 max-w-full overflow-x-auto overflow-y-hidden font-medium tracking-[-0.02em] whitespace-nowrap">
                        {cell.value}
                    </div>
                </div>
            ))}
        </div>
    );
}

function FactRow({ children, label }: { children: ReactNode; label: ReactNode }) {
    return (
        <div className="text-app-label flex min-h-11 items-center justify-between gap-3 border-b py-2.5">
            <dt className="text-muted-foreground min-w-0 wrap-anywhere">{label}</dt>
            <dd className="dash-figure flex min-w-0 shrink-0 items-center justify-end gap-2 font-medium whitespace-nowrap">
                {children}
            </dd>
        </div>
    );
}

function GoalFacts({
    detail,
    hasForecast,
    pastDue,
    view,
}: {
    detail: GoalDetailData;
    hasForecast: boolean;
    pastDue: boolean;
    view: GoalView;
}) {
    const copy = useIntlayer("dashboard-goals");
    const { ledger } = useDashboard();
    const format = useGoalMoney();
    const date = useDateFormat();
    const { reached } = view.progress;
    const { comparable, targetDay } = view;
    const { hasCompleted, plan } = detail;
    const overdue = targetDay === null ? 0 : daysBetween(targetDay, ledger.today);
    const rows: ReactNode[] = [];
    rows.push(
        <FactRow key="account" label={copy.detail.account}>
            <span className="font-sans tracking-normal">{view.account.name}</span>
        </FactRow>
    );
    if (comparable && !pastDue) {
        rows.push(
            <FactRow key="started" label={copy.detail.startedDate({ date: date.full(view.startDay) })}>
                {format(view.start, view.savedCurrency)}
            </FactRow>
        );
    }
    if (comparable && !reached && !pastDue) {
        if (hasForecast && targetDay !== null) {
            rows.push(
                <FactRow key="target" label={copy.detail.targetDate({ date: date.full(targetDay) })}>
                    {format(view.target, view.targetCurrency)}
                </FactRow>
            );
        } else {
            rows.push(
                <FactRow key="target" label={copy.columns.target}>
                    {format(view.target, view.targetCurrency)}
                </FactRow>
            );
        }
    }
    if (reached && targetDay !== null) {
        rows.push(
            <FactRow key="due" label={copy.columns.due}>
                {date.full(targetDay)}
            </FactRow>
        );
    }
    if (!comparable && targetDay !== null) {
        rows.push(
            <FactRow key="due" label={copy.columns.due}>
                {date.full(targetDay)}
            </FactRow>
        );
    }
    if (pastDue && targetDay !== null) {
        rows.push(
            <FactRow key="due" label={copy.columns.due}>
                {date.full(targetDay)}
            </FactRow>,
            <FactRow key="overdue" label={copy.detail.daysOverdue}>
                {overdue === 1 ? copy.detail.dayOne.value : copy.detail.days({ count: String(overdue) }).value}
            </FactRow>
        );
    }
    if (comparable && !reached && !pastDue && hasForecast && targetDay !== null && hasCompleted && plan !== null) {
        rows.push(
            <FactRow key="average" label={copy.detail.monthlyAverage}>
                {format(plan.average, ledger.currency)}
            </FactRow>
        );
    }
    return (
        <section className="min-w-0">
            <SectionHead title={copy.detail.detailsTitle} />
            <dl className="mt-1 flex flex-col">{rows}</dl>
        </section>
    );
}

function SharedBalance({ others }: { others: readonly GoalView[] }) {
    const copy = useIntlayer("dashboard-goals");
    const format = useGoalMoney();
    if (others.length === 0) {
        return null;
    }
    return (
        <section className="min-w-0">
            <SectionHead title={copy.detail.sharedBalance} />
            <dl className="mt-1 flex flex-col">
                {others.map((other) => (
                    <div
                        className="text-app-label flex min-h-11 items-center justify-between gap-3 border-b py-2.5"
                        key={other.id}
                    >
                        <dt className="min-w-0 truncate">{other.name}</dt>
                        <dd className="dash-figure shrink-0 font-medium whitespace-nowrap">
                            {other.progress.reached
                                ? copy.pace.reached
                                : `${format(other.saved, other.savedCurrency)} ${copy.detail.ofTarget({ amount: format(other.target, other.targetCurrency) }).value}`}
                        </dd>
                    </div>
                ))}
            </dl>
        </section>
    );
}

function NetAdditions({ added, view }: { added: readonly MonthAdded[]; view: GoalView }) {
    const copy = useIntlayer("dashboard-goals");
    const format = useGoalMoney();
    const date = useDateFormat();
    const net = netAdditions(added);
    if (net.full === null) {
        return null;
    }
    const { currency } = view.account;
    const fullLabel =
        net.full.count === 1
            ? copy.detail.fullMonthOne({ month: date.monthShort(net.full.from) })
            : copy.detail.fullMonths({
                  count: String(net.full.count),
                  from: date.monthShort(net.full.from),
                  to: date.monthShort(net.full.to),
              });
    return (
        <section className="min-w-0">
            <SectionHead title={copy.detail.netAdditions} />
            <div className="mt-1 flex flex-col">
                <PairRow label={fullLabel}>{format(net.full.total, currency)}</PairRow>
                {net.current === null ? null : (
                    <PairRow label={copy.detail.monthSoFar({ month: date.month(net.current.month) })}>
                        {format(net.current.total, currency)}
                    </PairRow>
                )}
            </div>
        </section>
    );
}

function BalanceArea({
    chart,
    even,
    hasForecast,
    pastDue,
    phone,
    view,
}: {
    chart: GoalChart | null;
    even: number | null;
    hasForecast: boolean;
    pastDue: boolean;
    phone: boolean;
    view: GoalView;
}) {
    const copy = useIntlayer("dashboard-goals");
    const { ledger } = useDashboard();
    const format = useGoalMoney();
    const date = useDateFormat();
    const { reached } = view.progress;
    const undated = view.targetDay === null;
    if (!view.comparable) {
        return (
            <section className={cn("min-w-0", phone ? "mt-5" : "pt-6")}>
                <SectionHead title={copy.chart.title} />
                <p className="text-muted-foreground text-app-label mt-2 border-b pb-4">
                    {missingRateMessage(view, copy)}
                </p>
            </section>
        );
    }
    const reachedDay = chart?.reachedDay ?? ledger.today;
    const { balance: balanceTitle, title: paceTitle } = copy.chart;
    const title = !reached && !undated ? paceTitle : balanceTitle;
    let right: ReactNode;
    if (reached || pastDue) {
        right = <GoalStandingText view={view} />;
    } else if (undated) {
        right = (
            <span className="dash-figure text-app-label font-medium">{format(view.saved, view.savedCurrency)}</span>
        );
    }
    let mode: "pace" | "plain" | "reached" = "pace";
    if (reached) {
        mode = "reached";
    } else if (undated) {
        mode = "plain";
    }
    let below: ReactNode;
    if (reached) {
        below = (
            <div className="text-app-label flex min-h-10 items-center justify-between gap-3 border-b py-2.5">
                <span className="text-muted-foreground">{copy.pace.reached}</span>
                <span className="dash-figure">{date.full(reachedDay)}</span>
            </div>
        );
    } else if (undated) {
        below = <DeadlineRow view={view} />;
    } else {
        below = (
            <>
                <DeadlineRow view={view} />
                {pastDue ? (
                    <>
                        <PairRow label={copy.columns.saved}>{format(view.saved, view.savedCurrency)}</PairRow>
                        <PairRow label={copy.columns.target}>{format(view.target, view.targetCurrency)}</PairRow>
                    </>
                ) : null}
            </>
        );
    }
    if (chart !== null && (hasForecast || chart.todayIndex > 0)) {
        return (
            <div className={cn("min-w-0", phone ? "mt-5" : "pt-6")}>
                <BalanceChart chart={chart} mode={phone ? "compact" : "wide"} view={view} />
                {hasForecast ? null : below}
            </div>
        );
    }
    if (phone) {
        return below;
    }
    return (
        <section className="min-w-0 pt-6">
            <SectionHead right={right} title={title} />
            <GoalMeter className="mt-1" even={even} mode={mode} value={view.progress.fraction} />
            {below}
        </section>
    );
}

function NotFound() {
    const { back, detail } = useIntlayer("dashboard-goals");
    return (
        <main className="@container flex min-h-dvh min-w-0 flex-col px-4 pb-5 sm:px-6">
            <div className="border-b">
                <PageBar
                    leading={
                        <Button
                            aria-label={back.value}
                            className="text-muted-foreground -ms-2"
                            nativeButton={false}
                            render={<Link to="/goals" viewTransition={viewTransition("push-left", { back: true })} />}
                            size="icon"
                            variant="ghost"
                        >
                            <Glyph icon={ArrowLeft01Icon} size={18} />
                        </Button>
                    }
                    title={detail.detailsTitle}
                />
            </div>
            <div className="mx-auto flex w-full max-w-[500px] flex-col items-center pt-16">
                <p className="text-app-compact mt-8 font-semibold">{detail.notFound}</p>
                <Button
                    className="mt-4"
                    nativeButton={false}
                    render={<Link to="/goals" viewTransition={viewTransition("push-left", { back: true })} />}
                    variant="outline"
                >
                    {back}
                </Button>
            </div>
        </main>
    );
}

function DetailPage({ goalId }: { goalId: string }) {
    const copy = useIntlayer("dashboard-goals");
    const { ledger } = useDashboard();
    const format = useGoalMoney();
    const percent = wholePercentFormat(useNumberLocale());
    const monthYear = useMonthYear();
    const phone = useViewport({ below: 48 });
    const { others, view } = useGoalViews(goalId);
    const detail = useGoalDetail(view);
    if (view === null || detail === null) {
        return <NotFound />;
    }
    const { chart, hasCompleted, plan, projection, rows } = detail;
    const { reached } = view.progress;
    const { comparable } = view;
    const undated = view.targetDay === null;
    const pastDue = view.targetDay !== null && view.targetDay < ledger.today && !reached;
    const hasForecast = comparable && !reached && !pastDue && !undated && chart !== null && projection !== null;
    const expected = view.progress.standing?.expected;
    const even = expected !== undefined && view.target > 0 ? expected / view.target : null;
    const needed = neededPerMonth(ledger, view);
    const overdue = view.targetDay === null ? 0 : daysBetween(view.targetDay, ledger.today);
    const cells = buildKpis({
        comparable,
        format,
        hasForecast,
        labels: {
            aboveTarget: copy.detail.aboveTarget.value,
            dayOne: copy.detail.dayOne.value,
            days: (count) => copy.detail.days({ count }).value,
            neededAMonth: copy.panel.neededAMonth.value,
            noRate: copy.pace.noRate.value,
            pastDue: copy.detail.pastDue.value,
            projected: copy.columns.projected.value,
            saved: copy.columns.saved.value,
            standing: copy.columns.standing.value,
            target: copy.columns.target.value,
            toGo: copy.kpi.toGo.value,
        },
        monthYear,
        needed,
        overdue,
        pastDue,
        percent,
        projectionDay: projection?.day ?? null,
        reached,
        undated,
        view,
    });
    const phoneCells = cells.slice(1);
    const showStrip = hasForecast && view.targetDay !== null && projection !== null;
    const net = netAdditions(detail.added);
    const showNet = view.comparable && !reached && !pastDue && net.full !== null;
    const facts = <GoalFacts detail={detail} hasForecast={hasForecast} pastDue={pastDue} view={view} />;
    const shared = <SharedBalance others={others} />;
    const balance = (
        <BalanceArea chart={chart} even={even} hasForecast={hasForecast} pastDue={pastDue} phone={phone} view={view} />
    );
    return (
        <main className="app-page-in @container flex min-h-dvh min-w-0 flex-col px-4 pb-5 sm:px-6">
            <DetailHeader phone={phone} view={view} />
            {phone ? (
                <div className="flex min-w-0 flex-col">
                    <div className="pt-4">
                        <GoalSummary view={view} savedLabel={cells[0]?.label}>
                            <div className="mt-3">
                                {phoneCells.map((cell) => (
                                    <div
                                        className="text-app-label flex min-h-11 items-center justify-between gap-3 border-b py-2.5"
                                        key={cell.key}
                                    >
                                        <span className="text-muted-foreground">{cell.label}</span>
                                        <span className="dash-figure font-medium whitespace-nowrap">{cell.value}</span>
                                    </div>
                                ))}
                            </div>
                        </GoalSummary>
                    </div>
                    {balance}
                    {showStrip && view.targetDay !== null && projection !== null ? (
                        <FinishStrip
                            mode="compact"
                            projection={projection.day}
                            targetDay={view.targetDay}
                            view={view}
                        />
                    ) : null}
                    {plan !== null && view.targetDay !== null ? (
                        <div className="mt-5 min-w-0">
                            <FinishScenarios
                                hasCompleted={hasCompleted}
                                mode="wide"
                                plan={plan}
                                targetDay={view.targetDay}
                            />
                        </div>
                    ) : null}
                    <ContributionHistory className="mt-5" mode="wide" rows={rows} view={view} />
                    <div className="mt-6 flex flex-col gap-6">
                        {facts}
                        {shared}
                        {showNet ? <NetAdditions added={detail.added} view={view} /> : null}
                    </div>
                </div>
            ) : (
                <>
                    <KpiBand cells={cells} />
                    <div className="grid min-w-0 gap-x-[30px] pb-8 @min-[52rem]:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
                        <div className="flex min-w-0 flex-col">
                            {balance}
                            {showStrip && view.targetDay !== null && projection !== null ? (
                                <FinishStrip
                                    mode="wide"
                                    projection={projection.day}
                                    targetDay={view.targetDay}
                                    view={view}
                                />
                            ) : null}
                            <ContributionHistory className="mt-5" mode="wide" rows={rows} view={view} />
                        </div>
                        <aside className="border-app-rule flex min-w-0 flex-col gap-6 border-t pt-6 @min-[52rem]:border-t-0 @min-[52rem]:border-l @min-[52rem]:pl-[30px]">
                            {facts}
                            {shared}
                            {plan !== null && view.targetDay !== null ? (
                                <FinishScenarios
                                    hasCompleted={hasCompleted}
                                    mode="wide"
                                    plan={plan}
                                    targetDay={view.targetDay}
                                />
                            ) : null}
                            {showNet ? <NetAdditions added={detail.added} view={view} /> : null}
                        </aside>
                    </div>
                </>
            )}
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
