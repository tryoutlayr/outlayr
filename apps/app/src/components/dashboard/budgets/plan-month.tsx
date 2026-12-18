import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ArrowUpRight01Icon from "@hugeicons/core-free-icons/ArrowUpRight01Icon";
import Coins01Icon from "@hugeicons/core-free-icons/Coins01Icon";
import Flag02Icon from "@hugeicons/core-free-icons/Flag02Icon";
import MoreVerticalIcon from "@hugeicons/core-free-icons/MoreVerticalIcon";
import Wallet01Icon from "@hugeicons/core-free-icons/Wallet01Icon";
import { monthKeyParts } from "@outlayr/money/year-plan";
import type { CategoryMonth, MonthProjection } from "@outlayr/money/year-plan";
import { Link, Navigate, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { PageBar } from "@/components/dashboard/shell/page-bar";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { isPeriodKey, periodKeyOf, periodOf, shiftPeriodKey } from "@/lib/dashboard-series-period";
import type { Period } from "@/lib/dashboard-series-period";
import { addDays, daysBetween } from "@/lib/ledger";
import { viewTransition } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { Dot, KpiBand, KpiCell, PaceChart, useMoney } from "./bud";
import { BudgetFlowsProvider } from "./budget-flows";
import { useBudgetFlows } from "./flow-context";
import { MONTHS_AHEAD } from "./model";
import { monthKeyOf, monthOverPlan, useYearPlan } from "./plan-model";
import type { PlanCategoryMeta, YearPlan } from "./plan-model";
import {
    INCOME_COLOR,
    LEFT_COLOR,
    SAVED_COLOR,
    SPENDING_COLOR,
    PlanCardHead,
    PlanMonthStepper,
    usePercentOne,
    usePlanMonths,
    usePlanName,
} from "./plan-parts";

const HALF = 0.5;
const ROW_GRID =
    "grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_2rem] items-center gap-x-2 gap-y-1 @[40rem]:grid-cols-[minmax(0,1fr)_90px_90px_90px_2rem] @[40rem]:gap-x-2.5 @[40rem]:gap-y-0";

interface MonthView {
    month: MonthProjection;
    period: Period;
    plan: YearPlan;
    year: number;
}

function useMonthBounds() {
    const { ledger } = useDashboard();
    const current = periodKeyOf(ledger.today, ledger.firstDayOfMonth);
    const earliest = ledger.rows.reduce((first, row) => (row.day < first ? row.day : first), ledger.today);
    const first = periodKeyOf(earliest, ledger.firstDayOfMonth);
    const last = shiftPeriodKey(current, MONTHS_AHEAD);
    return { current, first, last };
}

function MonthBar({ view }: { view: MonthView }) {
    const copy = useIntlayer("dashboard-budgets-plan");
    const names = usePlanMonths();
    const navigate = useNavigate();
    const { ledger } = useDashboard();
    const { open } = useBudgetFlows();
    const bounds = useMonthBounds();
    const yearSearch = view.year === Number(ledger.today.slice(0, 4)) ? undefined : String(view.year);
    const go = (key: string) =>
        navigate({
            params: { month: key },
            search: (prev) => prev,
            to: "/budgets/plan/$month",
            viewTransition: viewTransition("dissolve"),
        });
    return (
        <div className="border-app-rule border-b">
            <PageBar
                leading={
                    <Button
                        aria-label={copy.back.value}
                        className="text-muted-foreground hover:text-app-ink -ms-2 size-8"
                        nativeButton={false}
                        render={
                            <Link
                                search={(prev) => ({ ...prev, period: yearSearch })}
                                to="/budgets/plan"
                                viewTransition={viewTransition("push-left", { back: true })}
                            />
                        }
                        size="icon-sm"
                        variant="ghost"
                    >
                        <Glyph icon={ArrowLeft01Icon} size={18} />
                    </Button>
                }
                title={<span className="truncate">{names.month(view.month.key)}</span>}
            >
                <div className="flex w-full items-center justify-between gap-2 @[40rem]:w-auto @[40rem]:justify-end">
                    <PlanMonthStepper
                        canNext={view.period.key < bounds.last}
                        canPrev={view.period.key > bounds.first}
                        first={bounds.first}
                        last={bounds.last}
                        onPick={go}
                        onStep={(steps) => go(shiftPeriodKey(view.period.key, steps))}
                        periodKey={view.period.key}
                    />
                    {view.month.status === "closed" ? null : (
                        <Button
                            onClick={() =>
                                open({ categoryId: null, income: false, kind: "plan", month: view.month.key })
                            }
                            size="default"
                            type="button"
                            variant="default"
                        >
                            <Glyph icon={Add01Icon} size={16} />
                            {copy.month.addCategoryShort}
                        </Button>
                    )}
                </div>
            </PageBar>
        </div>
    );
}

function MonthKpis({ view }: { view: MonthView }) {
    const { columns, kpi, status: statusCopy } = useIntlayer("dashboard-budgets-plan");
    const money = useMoney();
    const percent = usePercentOne();
    const { month } = view;
    const closed = month.status === "closed";
    const short = month.left < -HALF;
    const shortLabel = short && !closed;
    const used = month.in > 0 ? (month.out + month.setAside) / month.in : 0;
    let incomeNote: ReactNode = kpi.expected;
    if (closed) {
        incomeNote = kpi.received;
    } else if (month.status === "current") {
        const toCome = month.inPlanned - month.inActual;
        incomeNote = toCome > HALF ? kpi.toComeShort({ amount: money(toCome) }) : kpi.allArrived;
    }
    const spendingLabel = month.status === "current" ? kpi.projectedSpending : kpi.spending;
    const spendingNote = month.status === "ahead" ? kpi.planned : kpi.logged({ amount: money(month.outActual) });
    let asideNote: ReactNode = statusCopy.closed;
    if (!closed) {
        // Decide from the shown figure: this formatter drops cents on its own rules, not the currency's.
        const figure = money(Math.abs(month.toAssign));
        if (figure === money(0)) {
            asideNote = kpi.allAssigned;
        } else if (month.toAssign > HALF) {
            asideNote = kpi.toAssign({ amount: figure });
        } else {
            asideNote = kpi.overassigned({ amount: figure });
        }
    }
    let leftLabel: ReactNode = columns.left;
    if (shortLabel) {
        leftLabel = kpi.shortLabel;
    } else if (month.status === "current") {
        leftLabel = kpi.leftThisMonth;
    } else if (month.status === "ahead") {
        leftLabel = kpi.leftByPlan;
    }
    const leftValue = shortLabel ? -month.left : month.left;
    const leftTone = shortLabel || (closed && leftValue < 0) ? "text-app-danger-text" : "";
    return (
        <KpiBand
            className="border-app-rule @[48rem]:[&>div+div]:border-app-rule grid-cols-2 gap-x-0 gap-y-4 rounded-none border-x-0 border-t-0 border-b bg-transparent p-0 pb-4 shadow-none @[48rem]:gap-y-0 @[48rem]:[&>div]:px-4 @[48rem]:[&>div+div]:border-s @[48rem]:[&>div:first-child]:ps-0"
            plan
        >
            <KpiCell color={INCOME_COLOR} icon={Coins01Icon} label={kpi.income} value={money(month.in)}>
                {incomeNote}
            </KpiCell>
            <KpiCell color={SPENDING_COLOR} icon={ArrowUpRight01Icon} label={spendingLabel} value={money(month.out)}>
                {spendingNote}
            </KpiCell>
            <KpiCell color={SAVED_COLOR} icon={Flag02Icon} label={kpi.setAside} value={money(month.setAside)}>
                {asideNote}
            </KpiCell>
            <KpiCell color={LEFT_COLOR} icon={Wallet01Icon} label={leftLabel} tone={leftTone} value={money(leftValue)}>
                {month.in > 0 ? (
                    <span>
                        {percent(used)} {kpi.ofIncome}
                    </span>
                ) : (
                    <span>{kpi.nothingPlanned}</span>
                )}
            </KpiCell>
        </KpiBand>
    );
}

function EntryName({ meta, view }: { meta: PlanCategoryMeta | undefined; view: MonthView }) {
    const planName = usePlanName();
    const { open } = useBudgetFlows();
    const color = meta?.income ? INCOME_COLOR : (meta?.color ?? "var(--color-app-muted)");
    const content = (
        <>
            <Dot color={color} />
            <span className="min-w-0 [overflow-wrap:anywhere]">{planName(meta)}</span>
        </>
    );
    const base = "flex w-full min-w-0 items-center gap-2.25 text-start text-app-body font-medium whitespace-normal";
    if (!meta?.plannable || view.month.status === "closed") {
        return <span className={base}>{content}</span>;
    }
    return (
        <button
            className={cn(
                base,
                "focus-visible:ring-ring rounded-sm hover:underline focus-visible:ring-2 focus-visible:outline-none"
            )}
            onClick={() => open({ categoryId: meta.id, income: meta.income, kind: "plan", month: view.month.key })}
            type="button"
        >
            {content}
        </button>
    );
}

function PlanRowMenu({
    entry,
    meta,
    onOpenChange,
    view,
}: {
    entry: CategoryMonth;
    meta: PlanCategoryMeta;
    onOpenChange: (open: boolean) => void;
    view: MonthView;
}) {
    const { menu } = useIntlayer("dashboard-budgets-plan");
    const { open } = useBudgetFlows();
    const planName = usePlanName();
    const canTrim = !entry.income && view.month.status !== "closed" && entry.planned > 0;
    return (
        <DropdownMenu onOpenChange={onOpenChange}>
            <DropdownMenuTrigger
                render={
                    <Button
                        aria-label={menu.more({ name: planName(meta) }).value}
                        className="text-muted-foreground hover:text-app-ink -me-1 size-7"
                        size="icon-sm"
                        type="button"
                        variant="ghost"
                    />
                }
            >
                <Glyph icon={MoreVerticalIcon} size={17} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52" sideOffset={4}>
                <DropdownMenuItem
                    onClick={() =>
                        open({ categoryId: meta.id, income: meta.income, kind: "plan", month: view.month.key })
                    }
                >
                    {menu.editPlan}
                </DropdownMenuItem>
                {canTrim ? (
                    <DropdownMenuItem
                        onClick={() => open({ categoryId: meta.id, kind: "trim", month: view.month.key })}
                    >
                        {menu.trimSpending}
                    </DropdownMenuItem>
                ) : null}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

function MoneyLine({ label, tone = "", value }: { label: ReactNode; tone?: string; value: ReactNode }) {
    return (
        <div
            className={cn(
                "border-app-rule text-app-label flex items-baseline justify-between gap-3 border-b py-2.5",
                tone
            )}
        >
            <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
            <span className="dash-figure flex-none text-end whitespace-nowrap">{value}</span>
        </div>
    );
}

function OutCard({ view }: { view: MonthView }) {
    const { columns, grid, kpi, month: copy } = useIntlayer("dashboard-budgets-plan");
    const money = useMoney();
    const { month, plan } = view;
    const [menuFor, setMenuFor] = useState<string | null>(null);
    const out = month.categories.filter((entry) => !entry.income);
    const closed = month.status === "closed";
    return (
        <section className="min-w-0">
            <PlanCardHead aside={copy.plannedAmount({ amount: money(month.outPlanned) })} title={kpi.spending} />
            {out.length > 0 ? (
                <>
                    <div
                        className={cn(
                            ROW_GRID,
                            "border-app-rule text-muted-foreground text-app-caption @[40rem]:text-app-label border-b py-2"
                        )}
                    >
                        <span className="col-start-1 row-start-1 hidden text-start @[40rem]:block">
                            {columns.category}
                        </span>
                        <span className="col-start-1 row-start-1 text-start @[40rem]:col-start-2 @[40rem]:text-end">
                            {columns.spent}
                        </span>
                        <span className="col-start-2 row-start-1 text-start @[40rem]:col-start-3 @[40rem]:text-end">
                            {grid.planLabel}
                        </span>
                        <span className="col-start-3 row-start-1 text-start @[40rem]:col-start-4 @[40rem]:text-end">
                            {copy.planLeft}
                        </span>
                        <span className="col-start-4 row-start-1 @[40rem]:col-start-5" />
                    </div>
                    {out.map((entry) => {
                        const meta = plan.categories.get(entry.categoryId);
                        const left = entry.planned - entry.actual;
                        const active = menuFor === entry.categoryId;
                        return (
                            <div
                                className={cn(
                                    ROW_GRID,
                                    "border-app-rule text-app-label border-b py-2 @[40rem]:min-h-[46px] @[40rem]:py-1.5",
                                    active && "bg-app-fill"
                                )}
                                key={entry.categoryId}
                            >
                                <span className="col-span-3 col-start-1 row-start-1 min-w-0 @[40rem]:col-span-1">
                                    <EntryName meta={meta} view={view} />
                                </span>
                                <code className="dash-figure col-start-1 row-start-2 text-start whitespace-nowrap @[40rem]:col-start-2 @[40rem]:row-start-1 @[40rem]:text-end">
                                    {money(entry.actual)}
                                </code>
                                <code className="dash-figure col-start-2 row-start-2 text-start whitespace-nowrap @[40rem]:col-start-3 @[40rem]:row-start-1 @[40rem]:text-end">
                                    {money(entry.planned)}
                                </code>
                                <code
                                    className={cn(
                                        "dash-figure col-start-3 row-start-2 text-start whitespace-nowrap @[40rem]:col-start-4 @[40rem]:row-start-1 @[40rem]:text-end",
                                        left < -HALF && "text-app-danger-text"
                                    )}
                                >
                                    {money(left)}
                                </code>
                                <span className="col-start-4 row-start-1 justify-self-end @[40rem]:col-start-5">
                                    {closed || !meta?.plannable ? null : (
                                        <PlanRowMenu
                                            entry={entry}
                                            meta={meta}
                                            onOpenChange={(next) => setMenuFor(next ? entry.categoryId : null)}
                                            view={view}
                                        />
                                    )}
                                </span>
                            </div>
                        );
                    })}
                </>
            ) : null}
        </section>
    );
}

function WhereCard({ view }: { view: MonthView }) {
    const { columns, grid, kpi, month: copy } = useIntlayer("dashboard-budgets-plan");
    const money = useMoney();
    const { month } = view;
    const short = month.left < -HALF;
    const shortRow = short && month.status !== "closed";
    const over = monthOverPlan(month);
    const setAsideValue = month.setAside === 0 ? money(0) : money(-month.setAside);
    const spendingValue = month.out === 0 ? money(0) : money(-month.out);
    const finalLabel = shortRow ? kpi.shortLabel : columns.left;
    const finalTone = shortRow || month.left < -HALF ? "text-app-danger-text" : "";
    return (
        <section className="min-w-0">
            <PlanCardHead title={copy.allocation} />
            <div>
                <MoneyLine label={kpi.income} value={money(month.in)} />
                {month.status === "current" ? (
                    <div className="border-app-rule text-app-label border-b py-2.5">
                        <div className="flex items-baseline justify-between gap-3">
                            <span>{kpi.spending}</span>
                            <span className="flex items-baseline gap-1.5">
                                <code className="dash-figure whitespace-nowrap">{money(month.out)}</code>
                                <span className="text-muted-foreground text-app-caption">{copy.projected}</span>
                            </span>
                        </div>
                        {over > HALF ? (
                            <div className="text-app-danger-text mt-1 text-end">
                                {grid.over} <code className="dash-figure">{money(over)}</code>
                            </div>
                        ) : null}
                    </div>
                ) : (
                    <MoneyLine label={kpi.spending} value={spendingValue} />
                )}
                <MoneyLine label={columns.setAside} value={setAsideValue} />
                <MoneyLine label={finalLabel} tone={finalTone} value={money(shortRow ? -month.left : month.left)} />
            </div>
        </section>
    );
}

function SpendingCard({ view }: { view: MonthView }) {
    const { month: copy } = useIntlayer("dashboard-budgets-plan");
    const budgets = useIntlayer("dashboard-budgets");
    const { ledger } = useDashboard();
    const money = useMoney();
    const { month, period } = view;
    const through = period.to < ledger.today ? period.to : ledger.today;
    const byDay = new Map<string, number>();
    for (const row of ledger.rows) {
        if (!row.income && row.day >= period.from && row.day <= through) {
            byDay.set(row.day, (byDay.get(row.day) ?? 0) + row.amount);
        }
    }
    const count = Math.max(0, daysBetween(period.from, through) + 1);
    const daily: number[] = [];
    let running = 0;
    for (let index = 0; index < count; index += 1) {
        running += byDay.get(addDays(period.from, index)) ?? 0;
        daily.push(running);
    }
    return (
        <section className="min-w-0">
            <PlanCardHead title={copy.actualSpending} />
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 pt-3 pb-1">
                <code className="dash-figure text-muted-foreground text-app-label">
                    {money(month.outActual)} / {money(month.outPlanned)}
                </code>
                <div className="text-muted-foreground text-app-caption flex items-center gap-x-4">
                    <span className="flex items-center gap-1.5">
                        <i aria-hidden className="bg-app-ink block h-0.5 w-4 rounded-full" />
                        {budgets.kpi.spent}
                    </span>
                    <span className="flex items-center gap-1.5">
                        <i aria-hidden className="border-app-muted block w-4 border-t border-dashed" />
                        {budgets.pace.even}
                    </span>
                </div>
            </div>
            <PaceChart
                currency={ledger.currency}
                daily={daily}
                forecast={month.status === "current" ? month.out : null}
                from={period.from}
                height={174}
                label={copy.spentAgainst.value}
                limit={month.outPlanned}
                today={ledger.today}
                total={period.days}
            />
        </section>
    );
}

function InCard({ view }: { view: MonthView }) {
    const { kpi, month: copy } = useIntlayer("dashboard-budgets-plan");
    const money = useMoney();
    const { open } = useBudgetFlows();
    const { month, plan } = view;
    const [menuFor, setMenuFor] = useState<string | null>(null);
    const income = month.categories.filter((entry) => entry.income);
    const closed = month.status === "closed";
    return (
        <section className="min-w-0">
            <PlanCardHead title={kpi.income} />
            {income.length === 0 && closed ? (
                <p className="text-muted-foreground text-app-label py-3">{copy.noIncome}</p>
            ) : null}
            {income.map((entry) => {
                const meta = plan.categories.get(entry.categoryId);
                let value = money(entry.planned);
                if (closed) {
                    value = money(entry.actual);
                } else if (month.status === "current") {
                    value = `${money(entry.actual)} / ${money(entry.planned)}`;
                }
                const tone = month.status === "current" ? "text-app-income" : "";
                const active = menuFor === entry.categoryId;
                return (
                    <div
                        className={cn(
                            "border-app-rule text-app-label flex min-w-0 items-center justify-between gap-2 border-b py-2.5",
                            active && "bg-app-fill"
                        )}
                        key={entry.categoryId}
                    >
                        <span className="min-w-0 flex-1">
                            <EntryName meta={meta} view={view} />
                        </span>
                        <span className="flex flex-none items-center gap-1">
                            <code className={cn("dash-figure whitespace-nowrap", tone)}>{value}</code>
                            {closed || !meta?.plannable ? null : (
                                <PlanRowMenu
                                    entry={entry}
                                    meta={meta}
                                    onOpenChange={(next) => setMenuFor(next ? entry.categoryId : null)}
                                    view={view}
                                />
                            )}
                        </span>
                    </div>
                );
            })}
            {closed ? null : (
                <Button
                    className="text-app-ink hover:bg-app-hover text-app-label h-11 w-full justify-center rounded-none font-medium"
                    onClick={() => open({ categoryId: null, income: true, kind: "plan", month: month.key })}
                    type="button"
                    variant="ghost"
                >
                    {copy.addIncome}
                </Button>
            )}
        </section>
    );
}

function SetAsideCard({ view }: { view: MonthView }) {
    const { columns } = useIntlayer("dashboard-budgets-plan");
    const money = useMoney();
    const { month, plan } = view;
    return (
        <section className="min-w-0">
            <PlanCardHead title={columns.setAside} />
            {month.goals.map(({ amount, goalId }) => {
                const goal = plan.goals.get(goalId);
                if (!goal) {
                    return null;
                }
                return (
                    <div
                        className="border-app-rule text-app-label flex items-center justify-between gap-3 border-b py-2.5"
                        key={goalId}
                    >
                        <span className="min-w-0 [overflow-wrap:anywhere]">{goal.name}</span>
                        <code className="dash-figure flex-none whitespace-nowrap">{money(amount)}</code>
                    </div>
                );
            })}
        </section>
    );
}

function EmptyMonth({ view }: { view: MonthView }) {
    const { empty, month: copy } = useIntlayer("dashboard-budgets-plan");
    const names = usePlanMonths();
    const { open } = useBudgetFlows();
    const closed = view.month.status === "closed";
    return (
        <div className="flex min-h-48 min-w-0 flex-1 flex-col items-center justify-center gap-3 py-8 text-center">
            <h2 className="text-app-heading font-[550] tracking-[-0.025em] [overflow-wrap:anywhere]">
                {closed
                    ? empty.monthTitle({ month: names.month(view.month.key) })
                    : empty.planFirst({ month: names.month(view.month.key) })}
            </h2>
            {closed ? null : (
                <Button
                    onClick={() => open({ categoryId: null, income: true, kind: "plan", month: view.month.key })}
                    size="default"
                    type="button"
                    variant="outline"
                >
                    {copy.addIncome}
                </Button>
            )}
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
    return (
        <main className="@container flex min-h-full min-w-0 flex-col px-4 pb-5 sm:px-6">
            <MonthBar view={view} />
            <div className="flex min-w-0 flex-1 flex-col" data-motion="dissolve" key={view.month.key}>
                {empty ? (
                    <EmptyMonth view={view} />
                ) : (
                    <>
                        <div className="mt-4">
                            <MonthKpis view={view} />
                        </div>
                        <div className="mt-5 mb-5 grid min-w-0 flex-1 gap-x-8 gap-y-6 @[54rem]:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)]">
                            <div className="flex min-w-0 flex-col">
                                <OutCard view={view} />
                            </div>
                            <div className="flex min-w-0 flex-col gap-6">
                                <WhereCard view={view} />
                                {month.status === "ahead" ? null : <SpendingCard view={view} />}
                                <InCard view={view} />
                                {month.goals.length > 0 ? <SetAsideCard view={view} /> : null}
                            </div>
                        </div>
                    </>
                )}
            </div>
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
