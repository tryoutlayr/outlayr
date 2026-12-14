import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ArrowUpRight01Icon from "@hugeicons/core-free-icons/ArrowUpRight01Icon";
import Calendar03Icon from "@hugeicons/core-free-icons/Calendar03Icon";
import Coins01Icon from "@hugeicons/core-free-icons/Coins01Icon";
import Flag02Icon from "@hugeicons/core-free-icons/Flag02Icon";
import MoreVerticalIcon from "@hugeicons/core-free-icons/MoreVerticalIcon";
import Scissor01Icon from "@hugeicons/core-free-icons/Scissor01Icon";
import SquareLock02Icon from "@hugeicons/core-free-icons/SquareLock02Icon";
import Wallet01Icon from "@hugeicons/core-free-icons/Wallet01Icon";
import { monthKeyParts } from "@outlayr/money/year-plan";
import type { CategoryMonth, MonthProjection } from "@outlayr/money/year-plan";
import { useBox } from "@outlayr/shared/use-box";
import { Link, Navigate, useNavigate } from "@tanstack/react-router";
import { Badge } from "panelui-web/badge";
import { Button } from "panelui-web/button";
import { Frame } from "panelui-web/frame";
import { Menu } from "panelui-web/menu";
import { Table } from "panelui-web/table";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { DataTable } from "@/components/dashboard/accounts/accounts-ui";
import { Glyph } from "@/components/dashboard/accounts/glyph";
import { Trend } from "@/components/dashboard/accounts/parts";
import { Empty } from "@/components/dashboard/home/empty";
import { useDateFormat, useWholeMoney } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { PageBar } from "@/components/dashboard/shell/page-bar";
import { MenuContent } from "@/components/ui/menu-content";
import { UNCATEGORIZED_ID } from "@/lib/dashboard-series-ledger";
import { isPeriodKey, periodKeyOf, periodOf, shiftPeriodKey } from "@/lib/dashboard-series-period";
import type { Period } from "@/lib/dashboard-series-period";
import { useNumberLocale } from "@/lib/exchange-locale";
import { addDays, daysBetween } from "@/lib/ledger";
import { viewTransition } from "@/lib/motion";
import { wholePercentFormat } from "@/lib/percent-format";

import { BudgetFlowsProvider } from "./budget-flows";
import { useBudgetFlows } from "./flow-context";
import { MONTHS_AHEAD } from "./model";
import { BADGE, KEPT, OK, Stepper, TRACE, WORTH, quiet, useMoney, useMonthNames, KpiBand, KpiCell } from "./parts";
import { monthKeyOf, UNCATEGORIZED_IN, useYearPlan } from "./plan-model";
import type { PlanCategoryMeta, YearPlan } from "./plan-model";
import { PlanUsed, usePlanName } from "./plan-parts";
import { BACK, PARENT, PlanCrumbs } from "./plan-year";

const SPENT_UNMEASURED = { height: 0, width: 288 };

const PERCENT = 100;
const HALF = 0.5;
const MUTED = "var(--color-muted-foreground)";
const STRONG = "var(--color-app-strong)";
const FIGURE = "dash-figure text-app-label!";
const NAME = "flex w-full min-w-0 items-center gap-2.25 text-start text-app-body font-medium whitespace-normal";
const CHART_HEIGHT = 250;
const CHART_LEFT = 44;
const TICKS = [1, 8, 15, 22] as const;

interface MonthView {
    month: MonthProjection;
    period: Period;
    plan: YearPlan;
    year: number;
}

function useMonthStep(periodKey: string) {
    const { ledger } = useDashboard();
    const current = periodKeyOf(ledger.today, ledger.firstDayOfMonth);
    const earliest = ledger.rows.reduce((first, row) => (row.day < first ? row.day : first), ledger.today);
    const first = periodKeyOf(earliest, ledger.firstDayOfMonth);
    const last = shiftPeriodKey(current, MONTHS_AHEAD);
    return { canNext: periodKey < last, canPrev: periodKey > first };
}

function MonthBar({ view }: { view: MonthView }) {
    const copy = useIntlayer("dashboard-budgets-plan");
    const { next, previous } = useIntlayer("dashboard-budgets");
    const names = useMonthNames();
    const navigate = useNavigate();
    const { canNext, canPrev } = useMonthStep(view.period.key);
    const { ledger } = useDashboard();
    const yearSearch = view.year === Number(ledger.today.slice(0, 4)) ? undefined : String(view.year);
    return (
        <PageBar
            title={
                <PlanCrumbs
                    back={
                        <Button
                            aria-label={copy.back.value}
                            className={BACK}
                            nativeButton={false}
                            render={
                                <Link
                                    search={(prev) => ({ ...prev, period: yearSearch })}
                                    to="/budgets/plan"
                                    viewTransition={viewTransition("push-left", { back: true })}
                                />
                            }
                            size="icon"
                            variant="outline"
                        >
                            <Glyph icon={ArrowLeft01Icon} size={16} />
                        </Button>
                    }
                    parent={
                        <Link
                            className={PARENT}
                            search={(prev) => ({ ...prev, period: yearSearch })}
                            to="/budgets/plan"
                            viewTransition={viewTransition("push-left", { back: true })}
                        >
                            {copy.title}
                        </Link>
                    }
                >
                    <span className="truncate">{names.month(view.period.key)}</span>
                    {view.month.status === "closed" ? (
                        <Badge className={`${BADGE} ms-1`} variant="outline">
                            {copy.status.closed}
                        </Badge>
                    ) : null}
                </PlanCrumbs>
            }
        >
            <Stepper
                canNext={canNext}
                canPrev={canPrev}
                label={names.long(view.period.key)}
                next={next.value}
                onStep={(steps) =>
                    navigate({
                        params: { month: shiftPeriodKey(view.period.key, steps) },
                        search: (prev) => prev,
                        to: "/budgets/plan/$month",
                        viewTransition: viewTransition("dissolve"),
                    })
                }
                previous={previous.value}
            />
        </PageBar>
    );
}

function MonthKpis({ view }: { view: MonthView }) {
    const { kpi } = useIntlayer("dashboard-budgets-plan");
    const money = useMoney();
    const percent = wholePercentFormat(useNumberLocale());
    const { month } = view;
    const short = month.left < -HALF;
    const empty = month.categories.length === 0 && month.goals.length === 0;
    let leftLabel: ReactNode = short ? kpi.shortBy : kpi.leftByPlan;
    if (month.status === "closed") {
        leftLabel = kpi.leftOver;
    } else if (month.status === "current") {
        leftLabel = short ? kpi.shortBy : kpi.leftThisMonth;
    }
    const used = month.in > 0 ? (month.out + month.setAside) / month.in : 0;
    let inNote: ReactNode = month.in > 0 ? kpi.expected : kpi.notYet;
    if (month.status === "closed") {
        inNote = kpi.allArrived;
    } else if (month.status === "current") {
        const toCome = month.inPlanned - month.inActual;
        inNote = toCome > HALF ? kpi.toCome({ amount: money(toCome) }) : kpi.allArrived;
    }
    const drift = month.outActual - month.outPlanned;
    let spentNote: ReactNode = quiet(kpi.notStarted);
    if (month.status !== "ahead" && Math.abs(drift) > HALF) {
        spentNote = (
            <span className="flex min-w-0 items-center gap-2">
                <Trend goodWhenUp={false} value={drift > 0 ? 1 : -1}>
                    {`${drift > 0 ? "+" : "-"}${money(Math.abs(drift))}`}
                </Trend>
                {quiet(drift > 0 ? kpi.overPlan : kpi.withinPlan)}
            </span>
        );
    } else if (month.status !== "ahead") {
        spentNote = null;
    }
    let plannedNote: ReactNode = quiet(kpi.setAsideAmount({ amount: money(month.setAside) }));
    if (month.status !== "closed" && month.in > 0) {
        // Decide from the shown figure: this formatter drops cents on its own rules, not the currency's.
        const figure = money(Math.abs(month.toAssign));
        if (figure === money(0)) {
            plannedNote = quiet(kpi.allAssigned);
        } else if (month.toAssign > 0) {
            plannedNote = quiet(kpi.toAssign({ amount: figure }));
        } else {
            plannedNote = (
                <span className="text-app-spend text-app-label min-w-0 truncate">
                    {kpi.assignedPast({ amount: figure })}
                </span>
            );
        }
    }
    return (
        <KpiBand plan>
            <KpiCell color={OK} icon={Coins01Icon} label={kpi.income} value={money(month.in)}>
                {quiet(inNote)}
            </KpiCell>
            <KpiCell
                color={TRACE}
                icon={ArrowUpRight01Icon}
                label={kpi.spending}
                value={money(month.status === "ahead" ? month.outPlanned : month.outActual)}
            >
                {spentNote}
            </KpiCell>
            <KpiCell color={KEPT} icon={Flag02Icon} label={kpi.setAside} value={money(month.setAside)}>
                {plannedNote}
            </KpiCell>
            <KpiCell
                color={WORTH}
                icon={Wallet01Icon}
                label={leftLabel}
                tone={short ? "text-app-spend" : ""}
                value={money(short && month.status !== "closed" ? -month.left : month.left)}
            >
                {empty || month.in <= 0 ? (
                    quiet(kpi.nothingPlanned)
                ) : (
                    <span className="flex min-w-0 items-center gap-2">
                        <Trend goodWhenUp={false} value={used > 1 ? 1 : 0}>
                            {percent(used)}
                        </Trend>
                        {quiet(kpi.ofIncome)}
                    </span>
                )}
            </KpiCell>
        </KpiBand>
    );
}

function CardHead({ aside, title }: { aside?: ReactNode; title: ReactNode }) {
    return (
        <Frame.Header className="flex! flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <Frame.Title as="h2" className="min-w-0 [overflow-wrap:anywhere] whitespace-normal">
                {title}
            </Frame.Title>
            {aside ? (
                <Frame.Action className="dash-figure text-muted-foreground text-app-label! row-span-1 min-w-0 self-center justify-self-end text-end whitespace-normal">
                    {aside}
                </Frame.Action>
            ) : null}
        </Frame.Header>
    );
}

function AddRow({ children, onClick }: { children: ReactNode; onClick: () => void }) {
    return (
        <Button
            className="text-app-tint h-11 w-full justify-start gap-1.5 rounded-none border-t px-5"
            onClick={onClick}
            type="button"
            variant="ghost"
        >
            <Glyph icon={Add01Icon} size={16} />
            <span className="text-app-label">{children}</span>
        </Button>
    );
}

function RowMenu({ entry, meta, view }: { entry: CategoryMonth; meta: PlanCategoryMeta; view: MonthView }) {
    const { menu } = useIntlayer("dashboard-budgets-plan");
    const { open } = useBudgetFlows();
    const planName = usePlanName();
    const canTrim = !entry.income && view.month.status !== "closed" && entry.planned > 0;
    return (
        <Menu>
            <Menu.Trigger
                render={
                    <Button
                        aria-label={menu.more({ name: planName(meta) }).value}
                        className="text-muted-foreground size-7"
                        size="icon"
                        variant="ghost"
                    />
                }
            >
                <Glyph icon={MoreVerticalIcon} size={17} />
            </Menu.Trigger>
            <MenuContent align="end" className="w-60" sideOffset={4}>
                <Menu.Item
                    onClick={() =>
                        open({ categoryId: meta.id, income: meta.income, kind: "plan", month: view.month.key })
                    }
                >
                    <Glyph icon={Calendar03Icon} size={16} />
                    {menu.plan({ year: view.year })}
                </Menu.Item>
                {canTrim ? (
                    <Menu.Item onClick={() => open({ categoryId: meta.id, kind: "trim", month: view.month.key })}>
                        <Glyph icon={Scissor01Icon} size={16} />
                        {menu.trim}
                    </Menu.Item>
                ) : null}
            </MenuContent>
        </Menu>
    );
}

function EntryName({ meta, view }: { meta: PlanCategoryMeta | undefined; view: MonthView }) {
    const planName = usePlanName();
    const { open } = useBudgetFlows();
    const color = meta?.income ? OK : (meta?.color ?? MUTED);
    if (!meta?.plannable || view.month.status === "closed") {
        return (
            <span className={NAME}>
                <i className="block size-2 flex-none rounded-full" style={{ background: color }} />
                <span className="min-w-0 [overflow-wrap:anywhere]">{planName(meta)}</span>
            </span>
        );
    }
    return (
        <button
            className={`${NAME} hover:underline`}
            onClick={() => open({ categoryId: meta.id, income: meta.income, kind: "plan", month: view.month.key })}
            type="button"
        >
            <i className="block size-2 flex-none rounded-full" style={{ background: color }} />
            <span className="min-w-0 [overflow-wrap:anywhere]">{planName(meta)}</span>
        </button>
    );
}

function NowCell({ entry }: { entry: CategoryMonth }) {
    const { row } = useIntlayer("dashboard-budgets-plan");
    const money = useMoney();
    if (entry.actual > entry.planned + HALF) {
        return (
            <span className={`${FIGURE} text-app-spend`}>
                {row.over({ amount: money(entry.actual - entry.planned) })}
            </span>
        );
    }
    if (entry.planned > 0 && entry.actual >= entry.planned - HALF) {
        return <span className={FIGURE}>{row.paid({ amount: money(entry.actual) })}</span>;
    }
    return <span className={FIGURE}>{row.left({ amount: money(entry.planned - entry.actual) })}</span>;
}

function noteOf(entry: CategoryMonth, daysLeft: number) {
    const left = entry.planned - entry.actual;
    return left > HALF && entry.actual < entry.planned - HALF ? left / Math.max(1, daysLeft) : null;
}

function SpendingDifference({ gap }: { gap: number }) {
    const { row } = useIntlayer("dashboard-budgets-plan");
    const money = useMoney();
    if (gap > HALF) {
        return <span className={`${FIGURE} text-app-spend`}>{row.over({ amount: money(gap) })}</span>;
    }
    return (
        <span className={`${FIGURE} text-muted-foreground`}>
            {gap < -HALF ? row.under({ amount: money(-gap) }) : row.onPlan}
        </span>
    );
}

function OutCard({ view }: { view: MonthView }) {
    const { columns, month: copy, row } = useIntlayer("dashboard-budgets-plan");
    const money = useMoney();
    const { ledger } = useDashboard();
    const { open } = useBudgetFlows();
    const { month, plan } = view;
    const out = month.categories.filter((entry) => !entry.income);
    const { status } = month;
    const daysLeft = daysBetween(ledger.today, view.period.to) + 1;
    const head: ReactNode[] =
        status === "ahead"
            ? [columns.category, columns.planned, columns.typical, ""]
            : [columns.category, columns.planned, columns.actual, columns.difference, ""];
    const aside =
        status === "ahead"
            ? money(month.outPlanned)
            : copy.of({ planned: money(month.outPlanned), spent: money(month.outActual) });
    const difference = month.outActual - month.outPlanned;
    return (
        <Frame className="min-w-0">
            <CardHead aside={aside} title={copy.out} />
            <Frame.Panel className="p-0">
                <DataTable
                    density="comfortable"
                    head={head}
                    numbers={status === "ahead" ? 2 : 3}
                    phoneHidden={status === "ahead" ? [3] : [3, 4]}
                >
                    {out.map((entry) => {
                        const meta = plan.categories.get(entry.categoryId);
                        const color = meta?.color ?? MUTED;
                        const perDay = status === "current" ? noteOf(entry, daysLeft) : null;
                        const typical = plan.projection.typical.get(entry.categoryId);
                        const result =
                            status === "closed" ? (
                                <SpendingDifference gap={entry.actual - entry.planned} />
                            ) : (
                                <NowCell entry={entry} />
                            );
                        const typicalNote =
                            typical === undefined ? null : (
                                <>
                                    {columns.typical} <span className={FIGURE}>{money(typical)}</span>
                                </>
                            );
                        return (
                            <Table.Row key={entry.categoryId}>
                                <Table.Cell>
                                    <span className="flex min-w-0 flex-col gap-1.5">
                                        <EntryName meta={meta} view={view} />
                                        {status === "ahead" ? null : (
                                            <PlanUsed color={color} planned={entry.planned} spent={entry.actual} />
                                        )}
                                        <span className="text-muted-foreground text-app-caption flex flex-wrap items-baseline gap-x-2 whitespace-normal sm:hidden">
                                            {status === "ahead" ? (
                                                typicalNote
                                            ) : (
                                                <>
                                                    {columns.actual}{" "}
                                                    <span className={FIGURE}>{money(entry.actual)}</span>
                                                    {result}
                                                </>
                                            )}
                                        </span>
                                    </span>
                                </Table.Cell>
                                <Table.Cell
                                    align="end"
                                    className={`${FIGURE} ${status === "ahead" ? "" : "text-muted-foreground"}`}
                                >
                                    {money(entry.planned)}
                                </Table.Cell>
                                {status === "ahead" ? (
                                    <Table.Cell align="end" className={`${FIGURE} text-muted-foreground`}>
                                        {typical === undefined ? "" : money(typical)}
                                    </Table.Cell>
                                ) : (
                                    <Table.Cell align="end" className={FIGURE}>
                                        {money(entry.actual)}
                                    </Table.Cell>
                                )}
                                {status === "ahead" ? null : (
                                    <Table.Cell align="end" className="whitespace-nowrap">
                                        <span className="flex min-w-0 flex-col items-end gap-0.5">
                                            {result}
                                            {perDay === null ? null : (
                                                <small className="dash-figure text-muted-foreground text-app-micro">
                                                    {row.perDay({ amount: money(perDay) })}
                                                </small>
                                            )}
                                        </span>
                                    </Table.Cell>
                                )}
                                <Table.Cell className="w-10 text-end">
                                    {status === "closed" || !meta?.plannable ? null : (
                                        <RowMenu entry={entry} meta={meta} view={view} />
                                    )}
                                </Table.Cell>
                            </Table.Row>
                        );
                    })}
                </DataTable>
                {status === "closed" ? null : (
                    <AddRow onClick={() => open({ categoryId: null, income: false, kind: "plan", month: month.key })}>
                        {copy.addCategory}
                    </AddRow>
                )}
            </Frame.Panel>
            {status === "ahead" ? null : (
                <Frame.Footer className="flex flex-wrap items-center justify-end gap-x-5 gap-y-1">
                    <span className="text-muted-foreground text-app-label flex items-baseline gap-1.5">
                        {columns.planned}
                        <span className="dash-figure text-foreground font-medium">{money(month.outPlanned)}</span>
                    </span>
                    <span className="text-muted-foreground text-app-label flex items-baseline gap-1.5">
                        {columns.actual}
                        <span className="dash-figure text-foreground font-medium">{money(month.outActual)}</span>
                    </span>
                    <span className="text-muted-foreground text-app-label flex items-baseline gap-1.5">
                        {columns.difference}
                        <SpendingDifference gap={difference} />
                    </span>
                </Frame.Footer>
            )}
        </Frame>
    );
}

function chartTop(value: number) {
    const magnitude = 10 ** Math.floor(Math.log10(Math.max(1, value)));
    const step = magnitude / 2;
    return Math.max(step, Math.ceil((value * 1.02) / step) * step);
}

function SpentChart({ view }: { view: MonthView }) {
    const { month: copy } = useIntlayer("dashboard-budgets-plan");
    const { ledger } = useDashboard();
    const { whole } = useWholeMoney(ledger.currency);
    const date = useDateFormat();
    const [ref, { width }] = useBox<HTMLElement>(SPENT_UNMEASURED);
    const { month, period } = view;
    const through = period.to < ledger.today ? period.to : ledger.today;
    const byDay = new Map<string, number>();
    for (const row of ledger.rows) {
        if (!row.income && row.day >= period.from && row.day <= through) {
            byDay.set(row.day, (byDay.get(row.day) ?? 0) + row.amount);
        }
    }
    const count = daysBetween(period.from, through) + 1;
    const cumulative: number[] = [];
    let running = 0;
    for (let index = 0; index < count; index += 1) {
        running += byDay.get(addDays(period.from, index)) ?? 0;
        cumulative.push(running);
    }
    const top = chartTop(Math.max(month.in, running));
    const x = (index: number) => CHART_LEFT + (index / Math.max(1, period.days - 1)) * (width - CHART_LEFT);
    const y = (value: number) => CHART_HEIGHT - 22 - (value / top) * (CHART_HEIGHT - 30);
    const path = cumulative.map((value, index) => `${index ? "L" : "M"}${x(index).toFixed(1)} ${y(value).toFixed(1)}`);
    const ticks = width < 360 ? [1, 15, period.days] : [...TICKS.filter((tick) => tick < period.days), period.days];
    return (
        <figure aria-label={copy.spentAgainst.value} ref={ref}>
            {width > 0 ? (
                <svg aria-hidden className="app-chart-in block overflow-visible" height={CHART_HEIGHT} width={width}>
                    {(month.in > 0 ? [0, month.in] : [0]).map((value) => (
                        <g key={value}>
                            <line
                                stroke={STRONG}
                                strokeDasharray="4 4"
                                x1={CHART_LEFT}
                                x2={width}
                                y1={y(value)}
                                y2={y(value)}
                            />
                            <text
                                className="dash-figure text-app-micro"
                                fill={MUTED}
                                style={{ textAnchor: "end" }}
                                x={36}
                                y={y(value) + 4}
                            >
                                {whole(value)}
                            </text>
                        </g>
                    ))}
                    {path.length > 1 ? (
                        <path d={path.join("")} fill="none" stroke={TRACE} strokeLinejoin="round" strokeWidth={2} />
                    ) : null}
                    {ticks.map((tick) => {
                        let anchor: "end" | "middle" | "start" = "middle";
                        if (tick === 1) {
                            anchor = "start";
                        } else if (tick === period.days) {
                            anchor = "end";
                        }
                        const day = addDays(period.from, tick - 1);
                        return (
                            <text
                                className="dash-figure text-app-micro"
                                fill={MUTED}
                                key={tick}
                                style={{ textAnchor: anchor }}
                                x={x(tick - 1)}
                                y={CHART_HEIGHT - 4}
                            >
                                {date.day(day)}
                            </text>
                        );
                    })}
                </svg>
            ) : (
                <div style={{ height: CHART_HEIGHT }} />
            )}
        </figure>
    );
}

function SpendingCard({ view }: { view: MonthView }) {
    const { month: copy } = useIntlayer("dashboard-budgets-plan");
    const money = useMoney();
    const { month } = view;
    return (
        <Frame className="min-w-0">
            <CardHead aside={money(month.outActual)} title={copy.actualSpending} />
            <Frame.Panel className="px-4 pt-3 pb-2">
                <SpentChart view={view} />
            </Frame.Panel>
        </Frame>
    );
}

function InCard({ view }: { view: MonthView }) {
    const { columns, month: copy } = useIntlayer("dashboard-budgets-plan");
    const money = useMoney();
    const date = useDateFormat();
    const { ledger } = useDashboard();
    const { open } = useBudgetFlows();
    const { month, period, plan } = view;
    const income = month.categories.filter((entry) => entry.income);
    const arrivals = new Map<string, string>();
    for (const row of ledger.parts) {
        if (row.income && row.day >= period.from && row.day <= period.to) {
            const id = row.topId === UNCATEGORIZED_ID ? UNCATEGORIZED_IN : row.topId;
            const seen = arrivals.get(id);
            if (seen === undefined || row.day > seen) {
                arrivals.set(id, row.day);
            }
        }
    }
    return (
        <Frame className="min-w-0">
            <CardHead
                aside={
                    month.status === "ahead"
                        ? money(month.inPlanned)
                        : copy.of({ planned: money(month.inPlanned), spent: money(month.inActual) })
                }
                title={copy.in}
            />
            <Frame.Panel className="p-0">
                {income.length > 0 ? (
                    <DataTable
                        density="comfortable"
                        head={
                            month.status === "ahead"
                                ? [columns.source, columns.planned]
                                : [
                                      columns.source,
                                      month.status === "closed" ? columns.got : columns.now,
                                      columns.arrived,
                                  ]
                        }
                        numbers={month.status === "ahead" ? 0 : 1}
                    >
                        {income.map((entry) => {
                            const arrived = arrivals.get(entry.categoryId);
                            return (
                                <Table.Row key={entry.categoryId}>
                                    <Table.Cell className="max-w-45">
                                        <EntryName meta={plan.categories.get(entry.categoryId)} view={view} />
                                    </Table.Cell>
                                    <Table.Cell align="end" className={FIGURE}>
                                        {money(month.status === "ahead" ? entry.planned : entry.actual)}
                                    </Table.Cell>
                                    {month.status === "ahead" ? null : (
                                        <Table.Cell align="end" className={`${FIGURE} text-muted-foreground`}>
                                            {arrived === undefined ? "" : date.day(arrived)}
                                        </Table.Cell>
                                    )}
                                </Table.Row>
                            );
                        })}
                    </DataTable>
                ) : (
                    <p className="text-muted-foreground text-app-label px-5 pb-4">{copy.noIncome}</p>
                )}
                {month.status === "closed" ? null : (
                    <AddRow onClick={() => open({ categoryId: null, income: true, kind: "plan", month: month.key })}>
                        {copy.addIncome}
                    </AddRow>
                )}
            </Frame.Panel>
        </Frame>
    );
}

function SetAsideCard({ view }: { view: MonthView }) {
    const { columns, month: copy, row } = useIntlayer("dashboard-budgets-plan");
    const money = useMoney();
    const names = useMonthNames();
    const { month, plan } = view;
    return (
        <Frame className="min-w-0">
            <CardHead aside={money(month.setAside)} title={copy.setAside} />
            <Frame.Panel className="p-0">
                <DataTable head={[columns.goal, columns.aMonth, columns.toward]} numbers={1} phoneHidden={[3]}>
                    {month.goals.map(({ amount, goalId }) => {
                        const goal = plan.goals.get(goalId);
                        if (!goal) {
                            return null;
                        }
                        const date =
                            goal.targetDay === null
                                ? ""
                                : `${names.short(goal.targetDay)} ${goal.targetDay.slice(0, 4)}`;
                        const target =
                            date === "" ? money(goal.target) : row.toward({ amount: money(goal.target), date });
                        return (
                            <Table.Row key={goalId}>
                                <Table.Cell className="max-w-45">
                                    <span className={NAME}>
                                        <Glyph
                                            icon={Flag02Icon}
                                            className="text-muted-foreground hidden flex-none sm:block"
                                            size={16}
                                        />
                                        <span className="min-w-0 [overflow-wrap:anywhere]">{goal.name}</span>
                                    </span>
                                    <span className="text-muted-foreground text-app-caption mt-1 block whitespace-normal sm:hidden">
                                        {columns.toward} <span className="dash-figure">{target}</span>
                                    </span>
                                </Table.Cell>
                                <Table.Cell align="end" className={FIGURE}>
                                    {money(amount)}
                                </Table.Cell>
                                <Table.Cell align="end" className={`${FIGURE} text-muted-foreground`}>
                                    {target}
                                </Table.Cell>
                            </Table.Row>
                        );
                    })}
                </DataTable>
            </Frame.Panel>
        </Frame>
    );
}

function WhereCard({ view }: { view: MonthView }) {
    const { kpi, month: copy } = useIntlayer("dashboard-budgets-plan");
    const money = useMoney();
    const { month } = view;
    const { out: spent, left } = month;
    const base = Math.max(month.in, spent + month.setAside, 1);
    const line = (label: ReactNode, value: number, last = false) => (
        <div className={`flex h-10 items-center justify-between ${last ? "" : "border-b"}`}>
            <span className="text-muted-foreground text-app-label">{label}</span>
            <span className={`dash-figure text-app-body ${value < 0 ? "text-app-spend" : ""}`}>{money(value)}</span>
        </div>
    );
    return (
        <Frame className="min-w-0 flex-1">
            <CardHead aside={money(month.in)} title={copy.allocation} />
            <Frame.Panel className="px-4">
                <div aria-hidden className="flex h-3 gap-0.5 overflow-hidden rounded-full">
                    <i
                        className="bg-app-trace block h-full rounded-full"
                        style={{ width: `${(spent / base) * PERCENT}%` }}
                    />
                    {month.setAside > 0 ? (
                        <i
                            className="bg-app-kept block h-full rounded-full"
                            style={{ width: `${(month.setAside / base) * PERCENT}%` }}
                        />
                    ) : null}
                    {left > 0 ? <i className="bg-app-income block h-full flex-1 rounded-full" /> : null}
                </div>
                <div className="mt-2.5">
                    {line(month.status === "closed" ? copy.spent : kpi.spending, spent)}
                    {line(copy.setAside, month.setAside)}
                    {line(month.status === "closed" ? copy.leftOver : copy.left, left, true)}
                </div>
            </Frame.Panel>
        </Frame>
    );
}

function EmptyMonth({ view }: { view: MonthView }) {
    const { empty, month: copy } = useIntlayer("dashboard-budgets-plan");
    const names = useMonthNames();
    const { open } = useBudgetFlows();
    const { key } = view.month;
    return (
        <Frame className="mt-4 mb-5 min-w-0 flex-1">
            <Frame.Panel className="flex flex-1 flex-col divide-y-0">
                <Empty
                    action={
                        view.month.status === "closed" ? undefined : (
                            <div className="flex flex-wrap justify-center gap-2">
                                <Button
                                    onClick={() => open({ categoryId: null, income: false, kind: "plan", month: key })}
                                    variant="outline"
                                >
                                    <Glyph icon={Add01Icon} size={16} />
                                    {copy.addCategory}
                                </Button>
                                <Button
                                    onClick={() => open({ categoryId: null, income: true, kind: "plan", month: key })}
                                >
                                    <Glyph icon={Add01Icon} size={16} />
                                    {copy.addIncome}
                                </Button>
                            </div>
                        )
                    }
                    body={view.month.status === "closed" ? undefined : empty.monthLine}
                    kind="panel"
                    title={empty.monthTitle({ month: names.month(view.period.key) })}
                />
            </Frame.Panel>
        </Frame>
    );
}

function ClosedMonth() {
    const { month } = useIntlayer("dashboard-budgets-plan");
    const { ledger } = useDashboard();
    const current = periodKeyOf(ledger.today, ledger.firstDayOfMonth);
    return (
        <div className="text-app-label mt-3 flex flex-wrap items-center gap-2">
            <Glyph icon={SquareLock02Icon} size={16} />
            <span className="min-w-0 flex-1">{month.lockedNote}</span>
            <Button
                nativeButton={false}
                render={<Link params={{ month: current }} search={(prev) => prev} to="/budgets/plan/$month" />}
                size="sm"
                variant="outline"
            >
                {month.openCurrent}
            </Button>
        </div>
    );
}

function PlanMonthBody({ periodKey }: { periodKey: string }) {
    const { ledger } = useDashboard();
    const key = monthKeyOf(periodKey);
    const { year } = monthKeyParts(key);
    const plan = useYearPlan(year);
    const month = plan.projection.months.find((each) => each.key === key);
    if (!month) {
        return null;
    }
    const view: MonthView = { month, period: periodOf(periodKey, ledger.firstDayOfMonth), plan, year };
    const empty = month.categories.length === 0 && month.goals.length === 0;
    const body = empty ? (
        <EmptyMonth view={view} />
    ) : (
        <div className="mt-4 mb-5 grid min-w-0 flex-1 gap-4 @[54rem]:grid-cols-[minmax(0,1.86fr)_minmax(0,1fr)]">
            <div className="flex min-w-0 flex-col gap-4">
                <OutCard view={view} />
                <InCard view={view} />
                {month.goals.length > 0 ? <SetAsideCard view={view} /> : null}
            </div>
            <div className="flex min-w-0 flex-col gap-4">
                <WhereCard view={view} />
                {month.status === "ahead" ? null : <SpendingCard view={view} />}
            </div>
        </div>
    );
    return (
        <main className="@container flex min-h-full min-w-0 flex-col px-4 pb-5 sm:px-6">
            <MonthBar view={view} />
            <MonthKpis view={view} />
            {month.status === "closed" ? <ClosedMonth /> : null}
            {body}
        </main>
    );
}

export function PlanMonthScreen({ month }: { month: string }) {
    if (!isPeriodKey(month)) {
        return <Navigate replace search={(prev) => prev} to="/budgets/plan" />;
    }
    return (
        <BudgetFlowsProvider>
            <PlanMonthBody periodKey={month} />
        </BudgetFlowsProvider>
    );
}
