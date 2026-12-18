import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import ArrowUpRight01Icon from "@hugeicons/core-free-icons/ArrowUpRight01Icon";
import Coins01Icon from "@hugeicons/core-free-icons/Coins01Icon";
import Flag02Icon from "@hugeicons/core-free-icons/Flag02Icon";
import Wallet01Icon from "@hugeicons/core-free-icons/Wallet01Icon";
import { monthKeyParts } from "@outlayr/money/year-plan";
import type { MonthKey, MonthProjection } from "@outlayr/money/year-plan";
import { Link, useSearch } from "@tanstack/react-router";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { PageBar } from "@/components/dashboard/shell/page-bar";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { periodKindOf } from "@/lib/dashboard-series-period";
import { viewTransition } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { Dot, KpiBand, KpiCell, useMoney } from "./bud";
import { BudgetFlowsProvider } from "./budget-flows";
import { useBudgetFlows } from "./flow-context";
import { monthOverPlan, periodKeyOfMonth, useYearPlan, yearGroupCell, yearSpendingCell } from "./plan-model";
import type { YearPlan } from "./plan-model";
import {
    INCOME_COLOR,
    LEFT_COLOR,
    SAVED_COLOR,
    SPENDING_COLOR,
    PlanYearStepper,
    usePlainNumbers,
    usePlanMonths,
    usePlanName,
} from "./plan-parts";

const TOP_CATEGORIES = 7;
const CHART_HEIGHT = 150;
const CHART_BASE = 120;
const CHART_BOTTOM = 30;
const BAR_MAX = 108;
const NEGATIVE_BAR_MAX = 26;
const YR_GRID = "grid grid-cols-[minmax(140px,2.4fr)_repeat(12,minmax(0,1fr))_minmax(56px,0.75fr)] items-center";

/** The year the plan reads: from `period` when it names one, the running year otherwise. */
export function usePlanYear() {
    const { ledger, setFilters } = useDashboard();
    const raw = useSearch({ from: "/_account/_app", select: (search) => search.period });
    const { today } = ledger;
    const current = Number(today.slice(0, 4));
    const earliest = ledger.rows.reduce((first, row) => (row.day < first ? row.day : first), today);
    const earliestYear = Number(earliest.slice(0, 4));
    const first = Math.min(current, earliestYear);
    const last = current + 1;
    const kind = raw === undefined ? null : periodKindOf(raw);
    const asked = raw !== undefined && kind !== null ? Number(raw.slice(0, 4)) : current;
    const year = Math.min(last, Math.max(first, asked));
    const go = (next: number) => setFilters({ period: next === current ? null : String(next) });
    return { canNext: year < last, canPrev: year > first, current, first, go, last, year };
}

export function PlanCrumbs({ back, children, parent }: { back: ReactNode; children: ReactNode; parent: ReactNode }) {
    return (
        <span className="flex min-w-0 flex-wrap items-center gap-2 whitespace-normal">
            {back}
            {parent}
            <Glyph icon={ArrowRight01Icon} className="text-muted-foreground flex-none" size={14} />
            {children}
        </span>
    );
}

export const BACK = "text-muted-foreground size-7.5";
export const PARENT = "text-muted-foreground hover:text-foreground text-app-label font-normal";

function projectionMonthOf(plan: YearPlan): MonthProjection | null {
    const { months } = plan.projection;
    return (
        months.find((month) => month.status === "current") ?? months.find((month) => month.status === "ahead") ?? null
    );
}

function sum(values: readonly (number | null)[]): number {
    return values.reduce<number>((total, value) => total + (value ?? 0), 0);
}

interface CategoryLine {
    cells: readonly (number | null)[];
    color: string;
    id: string;
    name: string;
    year: number;
}

function categoryLines(
    plan: YearPlan,
    planName: ReturnType<typeof usePlanName>,
    options: { group: boolean; income: boolean }
): CategoryLine[] {
    const lines: CategoryLine[] = [];
    for (const meta of plan.categories.values()) {
        if (meta.income !== options.income) {
            continue;
        }
        const cells = plan.projection.months.map((month) => {
            const entry = month.categories.find((candidate) => candidate.categoryId === meta.id);
            return options.group ? yearGroupCell(month, entry) : yearSpendingCell(month, entry);
        });
        if (cells.every((value) => value === null)) {
            continue;
        }
        lines.push({
            cells,
            color: meta.color,
            id: meta.id,
            name: planName(meta),
            year: sum(cells),
        });
    }
    return lines;
}

function goalLines(plan: YearPlan): CategoryLine[] {
    const lines: CategoryLine[] = [];
    for (const goal of plan.goals.values()) {
        const cells = plan.projection.months.map(
            (month) => month.goals.find((entry) => entry.goalId === goal.id)?.amount ?? 0
        );
        if (cells.every((value) => value === 0)) {
            continue;
        }
        lines.push({
            cells,
            color: SAVED_COLOR,
            id: goal.id,
            name: goal.name,
            year: sum(cells),
        });
    }
    return lines;
}

function YearBar({
    empty,
    primaryMonth,
    year,
}: {
    empty: boolean;
    primaryMonth: MonthKey | null;
    year: ReturnType<typeof usePlanYear>;
}) {
    const copy = useIntlayer("dashboard-budgets-plan");
    const budgets = useIntlayer("dashboard-budgets");
    const names = usePlanMonths();
    const { open } = useBudgetFlows();
    return (
        <div className="border-app-rule border-b">
            <PageBar
                leading={
                    <Button
                        aria-label={budgets.back.value}
                        className="text-muted-foreground hover:text-app-ink -ms-2 size-8"
                        nativeButton={false}
                        render={
                            <Link
                                search={(prev) => ({ ...prev, period: undefined })}
                                to="/budgets"
                                viewTransition={viewTransition("push-left", { back: true })}
                            />
                        }
                        size="icon-sm"
                        variant="ghost"
                    >
                        <Glyph icon={ArrowLeft01Icon} size={18} />
                    </Button>
                }
                title={budgets.annualPlan.value}
            >
                <div className="flex items-center gap-2">
                    <PlanYearStepper
                        canNext={year.canNext}
                        canPrev={year.canPrev}
                        first={year.first}
                        last={year.last}
                        onPick={year.go}
                        onStep={(steps) => year.go(year.year + steps)}
                        year={year.year}
                    />
                    {empty || primaryMonth === null ? null : (
                        <Button
                            className="hidden @[40rem]:inline-flex"
                            onClick={() => open({ categoryId: null, income: false, kind: "plan", month: primaryMonth })}
                            size="default"
                            type="button"
                            variant="default"
                        >
                            {copy.grid.planForMonth({ month: names.month(primaryMonth) })}
                        </Button>
                    )}
                </div>
            </PageBar>
        </div>
    );
}

function YearKpis({ plan }: { plan: YearPlan }) {
    const { columns, kpi } = useIntlayer("dashboard-budgets-plan");
    const money = useMoney();
    const { totals, unassigned } = plan.projection;
    return (
        <KpiBand
            className="border-app-rule @[48rem]:[&>div+div]:border-app-rule grid-cols-2 gap-x-0 gap-y-4 rounded-none border-x-0 border-t-0 border-b bg-transparent p-0 pb-4 shadow-none @[48rem]:gap-y-0 @[48rem]:[&>div]:px-4 @[48rem]:[&>div+div]:border-s @[48rem]:[&>div:first-child]:ps-0"
            plan
        >
            <KpiCell color={INCOME_COLOR} icon={Coins01Icon} label={kpi.income} value={money(totals.in)} />
            <KpiCell color={SPENDING_COLOR} icon={ArrowUpRight01Icon} label={kpi.spending} value={money(totals.out)} />
            <KpiCell color={SAVED_COLOR} icon={Flag02Icon} label={kpi.setAside} value={money(totals.setAside)} />
            <KpiCell
                color={LEFT_COLOR}
                icon={Wallet01Icon}
                label={columns.left}
                tone={unassigned < 0 ? "text-app-danger-text" : ""}
                value={money(unassigned)}
            />
        </KpiBand>
    );
}

function EmptyYear({ plan, primaryMonth }: { plan: YearPlan; primaryMonth: MonthKey | null }) {
    const { empty } = useIntlayer("dashboard-budgets-plan");
    const names = usePlanMonths();
    const { open } = useBudgetFlows();
    return (
        <div className="flex min-h-48 min-w-0 flex-1 flex-col items-center justify-center gap-3 py-8 text-center">
            <h2 className="text-app-heading font-[550] tracking-[-0.025em] [overflow-wrap:anywhere]">
                {empty.startYear({ year: plan.projection.year })}
            </h2>
            {primaryMonth === null ? null : (
                <Button
                    onClick={() => open({ categoryId: null, income: false, kind: "plan", month: primaryMonth })}
                    size="default"
                    type="button"
                    variant="default"
                >
                    {empty.planFirst({ month: names.month(primaryMonth) })}
                </Button>
            )}
        </div>
    );
}

function GroupLabel({
    children,
    controls,
    expanded,
    onToggle,
}: {
    children: ReactNode;
    controls?: string;
    expanded: boolean;
    onToggle?: () => void;
}) {
    if (!onToggle) {
        return (
            <span className="flex min-w-0 items-center gap-1.5">
                <span aria-hidden className="size-3.5 flex-none" />
                <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
            </span>
        );
    }
    return (
        <button
            aria-controls={controls}
            aria-expanded={expanded}
            className="focus-visible:ring-ring flex min-w-0 items-center gap-1.5 rounded-sm text-left hover:underline focus-visible:ring-2 focus-visible:outline-none"
            onClick={onToggle}
            type="button"
        >
            <Glyph
                className="text-muted-foreground flex-none"
                icon={expanded ? ArrowDown01Icon : ArrowRight01Icon}
                size={14}
            />
            <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
        </button>
    );
}

interface MonthSelection {
    index: number;
    select: (index: number) => void;
    labels: string[];
}

function YearRow({
    cells,
    selection,
    label,
    labelClassName,
    plain,
    rowClassName,
    strong = false,
    total,
}: {
    cells: readonly (number | null)[];
    selection: MonthSelection;
    label: ReactNode;
    labelClassName?: string;
    plain: (value: number) => string;
    rowClassName?: string;
    strong?: boolean;
    total: number;
}) {
    return (
        <div className={cn(YR_GRID, "border-app-rule border-b", rowClassName)}>
            <div className={cn("text-app-label min-w-0 py-2 text-start [overflow-wrap:anywhere]", labelClassName)}>
                {label}
            </div>
            {cells.map((value, index) => (
                <button
                    type="button"
                    aria-pressed={index === selection.index}
                    aria-label={`${selection.labels[index]} ${value === null ? "-" : plain(value)}`}
                    onClick={() => selection.select(index)}
                    tabIndex={-1}
                    className={cn(
                        "dash-figure text-app-label hover:bg-app-highlight self-stretch px-1 py-2 text-center whitespace-nowrap",
                        index === selection.index && "bg-app-highlight",
                        strong && "font-semibold",
                        value !== null && value < 0 && "text-app-danger-text"
                    )}
                    key={index}
                >
                    {value === null ? "-" : plain(value)}
                </button>
            ))}
            <div
                className={cn(
                    "dash-figure text-app-label px-1 py-2 text-end whitespace-nowrap",
                    strong && "font-semibold",
                    total < 0 && "text-app-danger-text"
                )}
            >
                {plain(total)}
            </div>
        </div>
    );
}

function MonthTooltipBody({ month }: { month: MonthProjection }) {
    const copy = useIntlayer("dashboard-budgets-plan");
    const names = usePlanMonths();
    const money = useMoney();
    const short = month.left < 0;
    const rows: { label: string; tone?: string; value: string }[] = [
        { label: copy.kpi.income.value, value: money(month.in) },
        { label: copy.kpi.spending.value, value: money(month.out) },
        { label: copy.kpi.setAside.value, value: money(month.setAside) },
        short
            ? { label: copy.kpi.shortLabel.value, tone: "text-app-danger-text", value: money(-month.left) }
            : {
                  label: copy.columns.left.value,
                  tone: month.left < 0 ? "text-app-danger-text" : "",
                  value: money(month.left),
              },
    ];
    return (
        <div className="grid min-w-44 gap-1">
            <div className="border-app-rule flex items-baseline justify-between gap-4 border-b pb-1.5">
                <span className="font-medium">{names.month(month.key)}</span>
                <span className="dash-figure text-muted-foreground">{monthKeyParts(month.key).year}</span>
            </div>
            {rows.map((row) => (
                <div className="flex items-baseline justify-between gap-4" key={row.label}>
                    <span className="text-muted-foreground">{row.label}</span>
                    <span className={cn("dash-figure", row.tone)}>{row.value}</span>
                </div>
            ))}
        </div>
    );
}

function YearChartRow({ months, selection }: { months: readonly MonthProjection[]; selection: MonthSelection }) {
    const copy = useIntlayer("dashboard-budgets-plan");
    const maxPositive = Math.max(...months.map((month) => Math.max(0, month.left)), 1);
    return (
        <div className={cn(YR_GRID, "border-app-rule border-b")}>
            <div className="text-app-label self-center py-2 font-medium">{copy.grid.leftByMonth}</div>
            {months.map((month, index) => {
                const positive = month.left > 0;
                const negative = month.left < 0;
                let height = 0;
                if (positive) {
                    height = Math.max(2, (month.left / maxPositive) * BAR_MAX);
                } else if (negative) {
                    height = Math.max(2, Math.min(NEGATIVE_BAR_MAX, (Math.abs(month.left) / maxPositive) * BAR_MAX));
                }
                return (
                    <button
                        type="button"
                        aria-label={selection.labels[index]}
                        aria-pressed={index === selection.index}
                        onClick={() => selection.select(index)}
                        className={cn(
                            "hover:bg-app-highlight focus-visible:ring-app-tint relative focus-visible:ring-2 focus-visible:outline-none",
                            index === selection.index && "bg-app-highlight"
                        )}
                        key={month.key}
                        style={{ height: CHART_HEIGHT }}
                    >
                        <span className="bg-app-rule absolute inset-x-0 block h-px" style={{ top: CHART_BASE }} />
                        {height > 0 ? (
                            <i
                                className="app-bar-scale-in absolute right-[28%] left-[28%] block rounded-xs"
                                style={{
                                    background: negative ? "var(--color-app-danger-text)" : "var(--color-app-muted)",
                                    height,
                                    top: negative ? CHART_BASE : undefined,
                                    bottom: negative ? undefined : CHART_BOTTOM,
                                    transformOrigin: negative ? "50% 0" : "50% 100%",
                                }}
                            />
                        ) : null}
                    </button>
                );
            })}
            <div />
        </div>
    );
}

function CompactMonths({
    currentIndex,
    months,
    primaryMonth,
}: {
    currentIndex: number;
    months: readonly MonthProjection[];
    primaryMonth: MonthKey | null;
}) {
    const copy = useIntlayer("dashboard-budgets-plan");
    const names = usePlanMonths();
    const money = useMoney();
    const { open } = useBudgetFlows();
    const maxPositive = Math.max(...months.map((month) => Math.max(0, month.left)), 1);
    return (
        <div className="mt-4 min-w-0 @[40rem]:hidden">
            <div className="flex items-center justify-between gap-2 pb-2">
                <h3 className="text-app-title font-[550] tracking-[-0.025em]">{copy.grid.leftByMonth}</h3>
                {primaryMonth === null ? null : (
                    <Button
                        onClick={() => open({ categoryId: null, income: false, kind: "plan", month: primaryMonth })}
                        size="sm"
                        type="button"
                        variant="default"
                    >
                        {copy.grid.planForMonth({ month: names.month(primaryMonth) })}
                    </Button>
                )}
            </div>
            <ul>
                {months.map((month, index) => {
                    const selected = index === currentIndex;
                    const bar = Math.min(100, (Math.abs(month.left) / maxPositive) * 100);
                    const over = monthOverPlan(month);
                    return (
                        <li className="border-app-rule border-b" key={month.key}>
                            <Link
                                className={cn(
                                    "text-app-label grid min-h-[45px] grid-cols-[2.5rem_minmax(0,1fr)_auto_1rem] items-center gap-2 px-1.5 py-2",
                                    selected && "bg-app-highlight"
                                )}
                                params={{ month: periodKeyOfMonth(month.key) }}
                                search={(prev) => prev}
                                to="/budgets/plan/$month"
                                viewTransition={viewTransition("push-left")}
                            >
                                <b className="font-semibold">{names.short(month.key)}</b>
                                <span className="border-app-rule relative ml-5 h-3 border-s">
                                    {bar > 0 ? (
                                        <i
                                            className="app-bar-grow-in absolute inset-y-0.5 left-0 block rounded-xs"
                                            style={{
                                                background:
                                                    month.left < 0
                                                        ? "var(--color-app-danger-text)"
                                                        : "var(--color-app-muted)",
                                                width: `${bar}%`,
                                            }}
                                        />
                                    ) : null}
                                </span>
                                <span className="flex min-w-0 flex-col items-end">
                                    <code
                                        className={cn(
                                            "dash-figure whitespace-nowrap",
                                            month.left < 0 && "text-app-danger-text"
                                        )}
                                    >
                                        {money(month.left)}
                                    </code>
                                    {over > 0 ? (
                                        <small className="dash-figure text-app-danger-text text-app-micro whitespace-nowrap">
                                            {copy.grid.over} {money(over)}
                                        </small>
                                    ) : null}
                                </span>
                                <Glyph className="text-muted-foreground flex-none" icon={ArrowRight01Icon} size={14} />
                            </Link>
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}

function PlanYearTable({ plan }: { plan: YearPlan }) {
    const copy = useIntlayer("dashboard-budgets-plan");
    const { ledger } = useDashboard();
    const names = usePlanMonths();
    const planName = usePlanName();
    const money = useMoney();
    const plain = usePlainNumbers();
    const id = useId();
    const [expanded, setExpanded] = useState({ in: false, out: false, setAside: false });
    const [allExpanded, setAllExpanded] = useState(false);
    const { months } = plan.projection;
    const currentIndex = months.findIndex((month) => month.status === "current");
    const [selectedIndex, setSelectedIndex] = useState(Math.max(0, currentIndex));
    const selection = {
        index: selectedIndex,
        select: setSelectedIndex,
        labels: months.map((month) => names.long(month.key)),
    };
    const inLines = categoryLines(plan, planName, { group: true, income: true });
    const outLines = categoryLines(plan, planName, { group: expanded.out, income: false });
    const goals = goalLines(plan);
    const detailOpen = expanded.in || expanded.out || expanded.setAside;
    const topLines = allExpanded ? outLines : outLines.slice(0, TOP_CATEGORIES);
    const restLines = outLines.slice(TOP_CATEGORIES);
    const otherCells = months.map((_, index) =>
        restLines.reduce<number>((total, line) => total + (line.cells[index] ?? 0), 0)
    );
    const otherYear = sum(otherCells);
    const focus = projectionMonthOf(plan);
    const focusOver = focus ? monthOverPlan(focus) : 0;
    const shortMonths = months.filter((month) => month.left < 0);
    const short = shortMonths.find((month) => month.status === "current") ?? shortMonths.at(-1);
    const planLabelIndex = currentIndex === -1 ? months.findIndex((month) => month.status === "ahead") : currentIndex;
    const actualLabelIndex = months.findIndex((month) => month.status === "closed");
    const toggle = (key: "in" | "out" | "setAside") =>
        setExpanded((previous) => ({ ...previous, [key]: !previous[key] }));
    const toggleAll = () => {
        if (detailOpen) {
            setExpanded({ in: false, out: false, setAside: false });
            setAllExpanded(true);
            return;
        }
        setAllExpanded((value) => !value);
    };
    const footerLabel =
        allExpanded && !detailOpen
            ? copy.grid.showLess.value
            : copy.grid.allCategories({ count: outLines.length }).value;
    const labelAt = (index: number) => {
        if (index === planLabelIndex) {
            return copy.grid.planLabel;
        }
        if (index === actualLabelIndex) {
            return copy.columns.actual;
        }
        return null;
    };
    return (
        <div className="mt-4 hidden min-w-0 @[40rem]:block">
            {focus ? (
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <b className="text-app-body font-medium">
                        {copy.grid.projectionTitle({ month: names.month(focus.key) })}
                    </b>
                    <span className="text-muted-foreground text-app-label flex flex-wrap items-baseline gap-x-1.5">
                        <code className="dash-figure text-app-ink">{money(focus.outPlanned)}</code>
                        <span>{copy.grid.plannedNote}</span>
                        {focusOver > 0 ? (
                            <>
                                <span>+</span>
                                <span className="text-app-danger-text">
                                    {copy.grid.over} <code className="dash-figure">{money(focusOver)}</code>
                                </span>
                                <span>=</span>
                                <code className="dash-figure text-app-ink">{money(focus.out)}</code>
                            </>
                        ) : null}
                    </span>
                </div>
            ) : null}
            <div className={cn("mt-2", !focus && "mt-0")}>
                <YearChartRow selection={selection} months={months} />
                <div className={cn(YR_GRID, "border-app-rule border-b font-semibold")}>
                    <div className="text-app-label py-2 text-start">{ledger.currency}</div>
                    {months.map((month, index) => (
                        <div
                            className={cn(
                                "text-app-label px-1 py-2 text-center whitespace-nowrap",
                                index === selectedIndex && "bg-app-highlight"
                            )}
                            key={month.key}
                        >
                            <Tooltip>
                                <TooltipTrigger
                                    render={
                                        <Link
                                            className="dash-figure focus-visible:ring-ring rounded-sm hover:underline focus-visible:ring-2 focus-visible:outline-none"
                                            params={{ month: periodKeyOfMonth(month.key) }}
                                            search={(prev) => prev}
                                            to="/budgets/plan/$month"
                                            viewTransition={viewTransition("push-left")}
                                        />
                                    }
                                >
                                    {names.short(month.key)}
                                </TooltipTrigger>
                                <TooltipContent
                                    className="bg-app-group text-app-ink border-app-rule rounded-app-lg [&>svg]:bg-app-group! [&>svg]:fill-app-group! w-auto max-w-none border p-3 shadow-(--shadow-app-popover)"
                                    sideOffset={6}
                                >
                                    <MonthTooltipBody month={month} />
                                </TooltipContent>
                            </Tooltip>
                        </div>
                    ))}
                    <div className="text-app-label px-1 py-2 text-end">{copy.columns.year}</div>
                </div>
                <div className="contents" id={`${id}-in`}>
                    <YearRow
                        cells={months.map((month) => month.in)}
                        selection={selection}
                        label={
                            <GroupLabel
                                controls={`${id}-in`}
                                expanded={expanded.in}
                                onToggle={inLines.length > 0 ? () => toggle("in") : undefined}
                            >
                                {copy.kpi.income}
                            </GroupLabel>
                        }
                        plain={plain}
                        total={plan.projection.totals.in}
                    />
                    {expanded.in
                        ? inLines.map((line) => (
                              <YearRow
                                  cells={line.cells}
                                  selection={selection}
                                  key={line.id}
                                  label={<span className="ps-5">{line.name}</span>}
                                  plain={plain}
                                  total={line.year}
                              />
                          ))
                        : null}
                </div>
                <div className="contents" id={`${id}-out`}>
                    <YearRow
                        cells={months.map((month) => month.out)}
                        selection={selection}
                        label={
                            <GroupLabel
                                controls={`${id}-out`}
                                expanded={expanded.out}
                                onToggle={outLines.length > 0 ? () => toggle("out") : undefined}
                            >
                                {copy.kpi.spending}
                            </GroupLabel>
                        }
                        plain={plain}
                        total={plan.projection.totals.out}
                    />
                    {expanded.out
                        ? outLines.map((line) => (
                              <YearRow
                                  cells={line.cells}
                                  selection={selection}
                                  key={line.id}
                                  label={<span className="ps-5">{line.name}</span>}
                                  plain={plain}
                                  total={line.year}
                              />
                          ))
                        : null}
                </div>
                <div className="contents" id={`${id}-set-aside`}>
                    <YearRow
                        cells={months.map((month) => month.setAside)}
                        selection={selection}
                        label={
                            <GroupLabel
                                controls={`${id}-set-aside`}
                                expanded={expanded.setAside}
                                onToggle={goals.length > 0 ? () => toggle("setAside") : undefined}
                            >
                                {copy.columns.setAside}
                            </GroupLabel>
                        }
                        plain={plain}
                        total={plan.projection.totals.setAside}
                    />
                    {expanded.setAside
                        ? goals.map((line) => (
                              <YearRow
                                  cells={line.cells}
                                  selection={selection}
                                  key={line.id}
                                  label={<span className="ps-5">{line.name}</span>}
                                  plain={plain}
                                  total={line.year}
                              />
                          ))
                        : null}
                </div>
                <YearRow
                    cells={months.map((month) => month.left)}
                    selection={selection}
                    label={<b>{copy.columns.left}</b>}
                    plain={plain}
                    rowClassName="border-app-strong border-t"
                    strong
                    total={plan.projection.unassigned}
                />
            </div>
            {!detailOpen && outLines.length > 0 ? (
                <div className="mt-4">
                    <div className={cn(YR_GRID, "border-app-rule border-b")}>
                        <div className="text-app-body py-2 text-start font-medium">{copy.grid.spendingByCategory}</div>
                        {months.map((month, index) => (
                            <div
                                className={cn(
                                    "text-muted-foreground text-app-micro px-1 py-2 text-center whitespace-nowrap",
                                    index === selectedIndex && "bg-app-highlight"
                                )}
                                key={month.key}
                            >
                                {labelAt(index)}
                            </div>
                        ))}
                        <div />
                    </div>
                    {topLines.map((line) => (
                        <YearRow
                            cells={line.cells}
                            selection={selection}
                            key={line.id}
                            label={
                                <span className="flex min-w-0 items-center gap-2">
                                    <Dot color={line.color} size={8} />
                                    <span className="min-w-0 [overflow-wrap:anywhere]">{line.name}</span>
                                </span>
                            }
                            plain={plain}
                            total={line.year}
                        />
                    ))}
                    {!allExpanded && restLines.length > 0 ? (
                        <YearRow
                            cells={otherCells}
                            selection={selection}
                            label={copy.grid.otherSpending}
                            plain={plain}
                            total={otherYear}
                        />
                    ) : null}
                </div>
            ) : null}
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 pt-3">
                <span className={cn("text-app-label", short && "text-app-danger-text")}>
                    {short ? (
                        copy.grid.shortMonth({
                            amount: money(-short.left),
                            month: names.month(short.key),
                        })
                    ) : (
                        <span className="text-app-income">{copy.grid.onTrack}</span>
                    )}
                </span>
                {outLines.length > 0 ? (
                    <Button className="text-app-ink" onClick={toggleAll} size="sm" type="button" variant="ghost">
                        {footerLabel}
                    </Button>
                ) : null}
            </div>
            <span className="sr-only">{copy.grid.label({ year: plan.projection.year })}</span>
        </div>
    );
}

function PlanYearBody() {
    const year = usePlanYear();
    const plan = useYearPlan(year.year);
    const empty = plan.projection.months.every((month) => month.categories.length === 0 && month.goals.length === 0);
    const primaryMonth = projectionMonthOf(plan)?.key ?? null;
    const currentIndex = plan.projection.months.findIndex((month) => month.status === "current");
    return (
        <main className="@container flex min-h-full min-w-0 flex-col px-4 pb-5 sm:px-6">
            <YearBar empty={empty} primaryMonth={primaryMonth} year={year} />
            <div className="flex min-w-0 flex-1 flex-col" data-motion="dissolve" key={year.year}>
                {empty ? (
                    <EmptyYear plan={plan} primaryMonth={primaryMonth} />
                ) : (
                    <>
                        <div className="mt-4">
                            <YearKpis plan={plan} />
                        </div>
                        <CompactMonths
                            currentIndex={currentIndex}
                            months={plan.projection.months}
                            primaryMonth={primaryMonth}
                        />
                        <PlanYearTable plan={plan} />
                    </>
                )}
            </div>
        </main>
    );
}

export function PlanYearScreen() {
    return (
        <BudgetFlowsProvider>
            <PlanYearBody />
        </BudgetFlowsProvider>
    );
}
