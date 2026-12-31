import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ArrowUp01Icon from "@hugeicons/core-free-icons/ArrowUp01Icon";
import { useHotkeys } from "@tanstack/react-hotkeys";
import { Link, Navigate, useNavigate, useSearch } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useLedgerDb } from "@/components/dashboard/accounts/flows";
import { Glyph } from "@/components/dashboard/accounts/glyph";
import { useCategoryName, useDateFormat } from "@/components/dashboard/home/format";
import { useInstallmentLabel } from "@/components/dashboard/installments/row-label";
import { LeftOutNote } from "@/components/dashboard/left-out-note";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { PageBar } from "@/components/dashboard/shell/page-bar";
import { SlotNotFound } from "@/components/slot-error";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { editedBudget } from "@/lib/budget-writes";
import { round, shownOf } from "@/lib/dashboard-series-ledger";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import { useNumberLocale } from "@/lib/exchange-locale";
import { daysBetween } from "@/lib/ledger";
import { ledgerBooks } from "@/lib/ledger-db";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";
import { wholePercentFormat } from "@/lib/percent-format";
import { reflow } from "@/lib/reflow";
import { cn } from "@/lib/utils";

import { SteadyLabel } from "../steady-label";
import { Dot, MonthStepper, PaceChart, RowMenu, useBudgetMonth, useMonthNames } from "./bud";
import { BudgetFlowsProvider } from "./budget-flows";
import { BudgetMeter } from "./budget-meter";
import { cadenceOf, useWindowNames } from "./cadence";
import type { Cadence } from "./cadence";
import { useBudgetFlows } from "./flow-context";
import {
    allBudgetsDetail,
    budgetDetail,
    budgetsOverview,
    headline,
    leftOutOf,
    linePace,
    overallDetail,
    planLeftOf,
} from "./model";
import type { BudgetDetail, BudgetLine, BudgetsOverview } from "./model";
import { monthKeyOf, useYearPlan } from "./plan-model";
import { OVERALL } from "./search";

const RECENT_ROWS = 3;
interface PlanFigures {
    actual: number;
    left: number;
    planned: number;
}

function useCategoryPlan(categoryId: string, periodKey: string): PlanFigures {
    const { ledger } = useDashboard();
    const plan = useYearPlan(Number(periodKey.slice(0, 4)));
    const top = categoryId === OVERALL ? null : (ledger.budgetTargets.get(categoryId)?.topId ?? categoryId);
    const month = plan.projection.months.find((each) => each.key === monthKeyOf(periodKey));
    const entry = top === null ? undefined : month?.categories.find((each) => each.categoryId === top);
    const planned = entry?.planned ?? 0;
    const actual = entry?.actual ?? 0;
    return { actual, left: planLeftOf(ledger, planned, actual), planned };
}

function useMoney() {
    const { ledger } = useDashboard();
    const { money } = useDisplayFormat();
    return (amount: number, sign?: "always" | "auto") => money(amount, ledger.currency, sign);
}

/** A limit no rate converts, in the currency it was set in. */
function useOwnMoney() {
    const { money } = useDisplayFormat();
    return ({ amount, currency }: { amount: number; currency: string }) => money(amount, currency);
}

function useRangeLabel() {
    const copy = useIntlayer("dashboard-budget-detail");
    const date = useDateFormat();
    return (from: string, to: string) => {
        if (from === to) {
            return date.day(from);
        }
        if (from.slice(0, 7) === to.slice(0, 7)) {
            return copy.range({ from: date.day(from), to: date.dayNumber(to) });
        }
        return copy.range({ from: date.day(from), to: date.day(to) });
    };
}

function useTransactionSearch(detail: BudgetDetail) {
    const { ledger } = useDashboard();
    const { period } = useBudgetMonth();
    const { from, to } = detail.window;
    // Transactions supports only top-level categories and one shared range for all their expenses.
    const ids =
        detail.categoryId === OVERALL && !detail.line
            ? budgetsOverview(ledger, period).lines.map((line) => line.categoryId)
            : [detail.categoryId];
    const categories = new Set(
        ids.flatMap((id) => (id === null || id === OVERALL ? [] : [ledger.budgetTargets.get(id)?.topId ?? id]))
    );
    return {
        category: [...categories].join(",") || undefined,
        from,
        to: period.to < to ? period.to : to,
        type: "expenses",
    };
}

function useBudgetPeers(categoryId: string) {
    const { ledger } = useDashboard();
    const { period } = useBudgetMonth();
    const tab = useSearch({ strict: false, select: (search) => search.tab });
    const copy = useIntlayer("dashboard-budget-detail");
    const categoryName = useCategoryName();
    const navigate = useNavigate();
    const model = budgetsOverview(ledger, period);
    const nameOfLine = (line: BudgetLine) =>
        line.customName ??
        (line.categoryId === null
            ? copy.overall.value
            : categoryName({ id: line.categoryId, name: line.categoryName }));
    const active = tab === "over" || tab === "open" ? tab : "budgets";
    let peers: { id: string; name: string }[];
    if (active === "open") {
        peers = model.open.map((line) => ({
            id: line.categoryId,
            name: categoryName({ id: line.categoryId, name: line.name }),
        }));
    } else if (active === "over") {
        const over =
            model.overall?.status === "over"
                ? [model.overall, ...model.lines.filter((line) => line.status === "over")]
                : model.lines.filter((line) => line.status === "over");
        peers = over.map((line) => ({ id: line.categoryId ?? OVERALL, name: nameOfLine(line) }));
    } else {
        const all = headline(model).known ? [{ id: OVERALL, name: copy.allBudgets.value }] : [];
        peers = [
            ...(model.overall ? [{ id: OVERALL, name: nameOfLine(model.overall) }] : all),
            ...model.lines.map((line) => ({ id: line.categoryId ?? OVERALL, name: nameOfLine(line) })),
            ...model.open.map((line) => ({
                id: line.categoryId,
                name: categoryName({ id: line.categoryId, name: line.name }),
            })),
        ];
    }
    const index = peers.findIndex((peer) => peer.id === categoryId);
    const canStep = peers.length > 1 && index !== -1;
    const step = (by: 1 | -1) => {
        if (!canStep) {
            return;
        }
        const next = peers[(index + by + peers.length) % peers.length];
        if (!next) {
            return;
        }
        void navigate({
            params: { categoryId: next.id },
            replace: true,
            resetScroll: false,
            search: (prev) => prev,
            to: "/budgets/$categoryId",
        });
    };
    useHotkeys(
        [
            { callback: () => step(1), hotkey: "J", options: { enabled: canStep, ignoreInputs: true } },
            { callback: () => step(-1), hotkey: "K", options: { enabled: canStep, ignoreInputs: true } },
        ],
        { ignoreDefaultPrevented: true }
    );
    return { canStep, index: index === -1 ? null : index + 1, step, total: peers.length };
}

function BudgetSteps({ nav }: { nav: ReturnType<typeof useBudgetPeers> }) {
    const copy = useIntlayer("dashboard-budget-detail");
    if (!nav.canStep) {
        return null;
    }
    return (
        <div className="flex items-center gap-0.5">
            <Button
                aria-label={copy.previousBudget.value}
                className="text-muted-foreground hover:text-app-ink size-app-control"
                onClick={() => nav.step(-1)}
                size="icon-sm"
                type="button"
                variant="ghost"
            >
                <Glyph icon={ArrowUp01Icon} size={15} />
            </Button>
            <span className="dash-figure text-muted-foreground text-app-label text-center tabular-nums">
                <SteadyLabel
                    className="text-center"
                    options={[copy.position({ at: String(nav.total), total: String(nav.total) }).value]}
                >
                    {copy.position({ at: String(nav.index ?? 0), total: String(nav.total) })}
                </SteadyLabel>
            </span>
            <Button
                aria-label={copy.nextBudget.value}
                className="text-muted-foreground hover:text-app-ink size-app-control"
                onClick={() => nav.step(1)}
                size="icon-sm"
                type="button"
                variant="ghost"
            >
                <Glyph icon={ArrowDown01Icon} size={15} />
            </Button>
        </div>
    );
}

function DetailMenu({
    categoryId,
    line,
    name,
    search,
}: {
    categoryId: string;
    line: BudgetLine | null;
    name: string;
    search: ReturnType<typeof useTransactionSearch>;
}) {
    const copy = useIntlayer("dashboard-budget-detail");
    const { open } = useBudgetFlows();
    let trailing: ReactNode;
    if (line) {
        trailing = (
            <>
                <DropdownMenuItem onClick={() => open({ budgetId: line.id, kind: "edit" })}>
                    {copy.menu.editLimit}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={() => open({ budgetId: line.id, kind: "delete" })}>
                    {copy.menu.deleteLimit}
                </DropdownMenuItem>
            </>
        );
    } else if (categoryId === OVERALL) {
        trailing = (
            <DropdownMenuItem onClick={() => open({ kind: "overall" })}>{copy.menu.setOverall}</DropdownMenuItem>
        );
    } else {
        trailing = (
            <DropdownMenuItem onClick={() => open({ categoryId, kind: "new" })}>{copy.menu.setLimit}</DropdownMenuItem>
        );
    }
    return (
        <RowMenu className="size-app-control -me-1" label={copy.more({ name }).value}>
            <DropdownMenuItem
                render={<Link search={search} to="/transactions" viewTransition={viewTransition("push-left")} />}
            >
                {copy.menu.viewAll}
            </DropdownMenuItem>
            {trailing}
        </RowMenu>
    );
}

function DetailHeader({
    categoryId,
    line,
    name,
    nav,
    search,
}: {
    categoryId: string;
    line: BudgetLine | null;
    name: string;
    nav: ReturnType<typeof useBudgetPeers>;
    search: ReturnType<typeof useTransactionSearch>;
}) {
    const copy = useIntlayer("dashboard-budget-detail");
    const { open } = useBudgetFlows();
    let primary: string = copy.menu.setLimit.value;
    if (line) {
        primary = copy.menu.editLimit.value;
    } else if (categoryId === OVERALL) {
        primary = copy.menu.setOverall.value;
    }
    const onPrimary = () => {
        if (line) {
            open({ budgetId: line.id, kind: "edit" });
        } else if (categoryId === OVERALL) {
            open({ kind: "overall" });
        } else {
            open({ categoryId, kind: "new" });
        }
    };
    return (
        <PageBar
            below={
                <div className="flex items-center justify-between gap-2 @[44rem]:hidden">
                    <MonthStepper />
                    <BudgetSteps nav={nav} />
                </div>
            }
            leading={
                <Button
                    aria-label={copy.back.value}
                    className="text-muted-foreground hover:text-app-ink size-app-control -ms-1.5"
                    render={
                        <Link
                            search={(prev) => prev}
                            to="/budgets"
                            viewTransition={viewTransition("push-left", { back: true })}
                        />
                    }
                    size="icon"
                    variant="ghost"
                >
                    <Glyph icon={ArrowLeft01Icon} size={17} />
                </Button>
            }
            title={name}
        >
            <div className="flex items-center gap-1.5">
                <span className="@max-[44rem]:hidden">
                    <BudgetSteps nav={nav} />
                </span>
                <span className="@max-[44rem]:hidden">
                    <MonthStepper />
                </span>
                <Button onClick={onPrimary} type="button">
                    <SteadyLabel
                        className="text-center"
                        options={[copy.menu.setLimit.value, copy.menu.editLimit.value, copy.menu.setOverall.value]}
                    >
                        {primary}
                    </SteadyLabel>
                </Button>
                <DetailMenu categoryId={categoryId} line={line} name={name} search={search} />
            </div>
        </PageBar>
    );
}

interface KpiItem {
    id: string;
    label: ReactNode;
    tone?: string;
    value: ReactNode;
}

function Kpis({ items }: { items: readonly KpiItem[] }) {
    return (
        <dl className="border-app-rule @[44rem]:[&>div+div]:border-app-rule grid grid-cols-2 gap-x-4 gap-y-4 border-b pb-4 @[44rem]:grid-cols-4 @[44rem]:gap-0 @[44rem]:[&>div]:px-5 @[44rem]:[&>div+div]:border-s @[44rem]:[&>div:first-child]:ps-0 @[44rem]:[&>div:last-child]:pe-0">
            {items.map((item) => (
                <div className="min-w-0" key={item.id}>
                    <dt className="text-muted-foreground text-app-label font-medium">{item.label}</dt>
                    <dd
                        className={cn(
                            "dash-figure text-app-heading mt-1 font-semibold tracking-tight [overflow-wrap:anywhere]",
                            item.tone
                        )}
                    >
                        {item.value}
                    </dd>
                </div>
            ))}
        </dl>
    );
}

function LineKpis({
    detail,
    isOverall,
    line,
    periodKey,
    plan,
}: {
    detail: BudgetDetail;
    isOverall: boolean;
    line: BudgetLine;
    periodKey: string;
    plan?: PlanFigures;
}) {
    const copy = useIntlayer("dashboard-budget-detail");
    const { ledger } = useDashboard();
    const money = useMoney();
    const names = useMonthNames();
    const own = useOwnMoney();
    const { effectiveLimit: limit, ownLimit } = line.standing;
    const { spent } = detail;
    const left = round(ledger, limit - spent);
    const closedPlan = detail.phase === "closed" && !isOverall && plan;
    const fourthLabel = closedPlan ? copy.kpi.monthPlan({ month: names.month(periodKey) }) : copy.kpi.forecast;
    const fourthValue = closedPlan
        ? money(plan.planned)
        : money(detail.phase === "current" ? (line.forecast ?? spent) : spent);
    return (
        <Kpis
            items={[
                { id: "spent", label: copy.kpi.spent, value: money(spent) },
                { id: "limit", label: copy.kpi.limit, value: ownLimit ? own(ownLimit) : money(limit) },
                {
                    id: "left",
                    label: copy.kpi.left,
                    tone: left < 0 && !ownLimit ? "text-app-danger-text" : undefined,
                    value: ownLimit ? copy.none : money(left),
                },
                { id: "fourth", label: fourthLabel, value: fourthValue },
            ]}
        />
    );
}

function OpenKpis({ detail }: { detail: BudgetDetail }) {
    const copy = useIntlayer("dashboard-budget-detail");
    const money = useMoney();
    const percent = new Intl.NumberFormat(useNumberLocale(), { maximumFractionDigits: 1, style: "percent" });
    return (
        <Kpis
            items={[
                { id: "spent", label: copy.kpi.spent, value: money(detail.spent) },
                { id: "share", label: copy.kpi.share, value: percent.format(detail.share) },
                {
                    id: "typical",
                    label: copy.kpi.typicalMonth,
                    value: detail.typical.amount === null ? copy.none : money(detail.typical.amount),
                },
                { id: "limit", label: copy.kpi.limit, value: copy.none },
            ]}
        />
    );
}

function AggregateKpis({ detail, overview }: { detail: BudgetDetail; overview: BudgetsOverview }) {
    const copy = useIntlayer("dashboard-budget-detail");
    const { ledger } = useDashboard();
    const money = useMoney();
    const limit = overview.totals.limits;
    const { spent } = detail;
    const { left, over } = headline(overview);
    const { pace } = overview;
    return (
        <Kpis
            items={[
                { id: "spent", label: copy.kpi.spent, value: money(spent) },
                { id: "limit", label: copy.kpi.effectiveLimit, value: money(limit) },
                {
                    id: "left",
                    label: copy.kpi.left,
                    tone: over ? "text-app-danger-text" : undefined,
                    value: money(round(ledger, left)),
                },
                {
                    id: "forecast",
                    label: copy.kpi.forecast,
                    value: money(detail.phase === "current" ? (pace?.forecast ?? spent) : spent),
                },
            ]}
        />
    );
}

function Group({ aside, children, title }: { aside?: ReactNode; children: ReactNode; title: ReactNode }) {
    return (
        <section className="min-w-0">
            <header className="border-app-rule flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b pb-2">
                <h2 className="text-app-title min-w-0 font-semibold tracking-tight [overflow-wrap:anywhere]">
                    {title}
                </h2>
                {aside === undefined || aside === null ? null : (
                    <div className="text-muted-foreground text-app-caption min-w-0 text-end [overflow-wrap:anywhere]">
                        {aside}
                    </div>
                )}
            </header>
            {children}
        </section>
    );
}

function DetailRow({
    children,
    label,
    plain = false,
    tone,
}: {
    children: ReactNode;
    label: ReactNode;
    plain?: boolean;
    tone?: string;
}) {
    return (
        <div className="border-app-rule flex min-h-10.5 items-center justify-between gap-3 border-b py-2 last:border-b-0">
            <dt className="text-app-body min-w-0 [overflow-wrap:anywhere]">{label}</dt>
            <dd
                className={cn(
                    "text-app-body min-w-0 text-end [overflow-wrap:anywhere]",
                    !plain && "dash-figure",
                    tone ?? "text-app-ink"
                )}
            >
                {children}
            </dd>
        </div>
    );
}

function PaceSection({
    detail,
    forecast,
    limit,
    spent,
    title,
}: {
    detail: BudgetDetail;
    forecast: number | null;
    limit: number | null;
    spent: number;
    title?: ReactNode;
}) {
    const copy = useIntlayer("dashboard-budget-detail");
    const { ledger } = useDashboard();
    const money = useMoney();
    const percent = wholePercentFormat(useNumberLocale());
    const hasLimit = limit !== null && limit > 0;
    const used = hasLimit ? spent / limit : null;
    const heading = detail.phase === "closed" ? copy.closed : (title ?? copy.spendingPace);
    const total = daysBetween(detail.window.from, detail.window.to) + 1;
    return (
        <Group
            aside={used === null || detail.phase === "closed" ? undefined : copy.used({ percent: percent(used) })}
            title={heading}
        >
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 pt-3 pb-2">
                <code className="dash-figure text-app-label text-app-ink">
                    {hasLimit ? `${money(spent)} / ${money(limit)}` : money(spent)}
                </code>
                <div className="text-muted-foreground text-app-caption flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span className="flex items-center gap-1.5">
                        <i aria-hidden className="bg-app-ink block h-0.5 w-4 rounded-full" />
                        {copy.kpi.spent}
                    </span>
                    {hasLimit ? (
                        <span className="flex items-center gap-1.5">
                            <i aria-hidden className="border-app-muted block w-4 border-t border-dashed" />
                            {copy.evenPace}
                        </span>
                    ) : null}
                </div>
            </div>
            <PaceChart
                currency={ledger.currency}
                daily={detail.daily}
                forecast={detail.phase === "current" ? forecast : null}
                from={detail.window.from}
                label={copy.spendingPace.value}
                limit={hasLimit ? limit : null}
                today={ledger.today}
                total={total}
            />
        </Group>
    );
}

function CarrySwitch({ line }: { line: BudgetLine }) {
    const copy = useIntlayer("dashboard-budget-detail");
    const { ledger } = useDashboard();
    const db = useLedgerDb();
    const committer = useLedgerCommitter();
    const carry = (rollover: boolean) => {
        const books = ledgerBooks(db);
        const fresh = (line.table === "budgets" ? books.budgets : books.mainBudget).find(
            (row) => row.localId === line.id
        );
        if (!fresh) {
            return;
        }
        const draft = { amount: null, name: fresh.name ?? "", rollover, startDay: null, type: fresh.type };
        void committer.commit([editedBudget({ ...ledger, books }, line.table, fresh, draft, Date.now())], {
            failed: copy.failed.value,
        });
        toast(rollover ? copy.toast.carryOn.value : copy.toast.carryOff.value);
    };
    return <Switch aria-label={copy.carryOver.value} checked={line.budget.rollover} onCheckedChange={carry} />;
}

function LimitSection({ line }: { line: BudgetLine }) {
    const copy = useIntlayer("dashboard-budget-detail");
    const { ledger } = useDashboard();
    const own = useOwnMoney();
    const money = useMoney();
    const date = useDateFormat();
    const cadence = cadenceOf(line.budget.type);
    const since =
        line.budget.startDate === null
            ? line.standing.from
            : new Date(line.budget.startDate + ledger.offsetAt(line.budget.startDate)).toISOString().slice(0, 10);
    const sinceLabel = copy.from({
        date: cadence === "day" || cadence === "week" ? date.day(since) : date.full(since),
    });
    const base = line.standing.ownLimit ? own(line.standing.ownLimit) : money(line.base);
    const chain =
        line.budget.rollover && !line.standing.ownLimit
            ? copy.chain.carried({
                  base: money(line.base),
                  carry: money(line.carry),
                  limit: money(line.effective),
              })
            : copy.chain.plain({ amount: base, cadence: copy.unit[cadence] });
    return (
        <Group aside={sinceLabel} title={copy.kpi.limit}>
            <dl>
                <div className="border-app-rule border-b py-3">
                    <dd>
                        <code className="dash-figure text-app-label text-app-ink [overflow-wrap:anywhere] whitespace-normal">
                            {chain}
                        </code>
                    </dd>
                </div>
                <DetailRow label={copy.carryOver}>
                    <CarrySwitch line={line} />
                </DetailRow>
            </dl>
        </Group>
    );
}

function PlanSection({ plan, periodKey }: { plan: PlanFigures; periodKey: string }) {
    const copy = useIntlayer("dashboard-budget-detail");
    const names = useMonthNames();
    const money = useMoney();
    return (
        <Group aside={names.month(periodKey)} title={copy.plan}>
            <dl>
                <DetailRow label={copy.planned}>{money(plan.planned)}</DetailRow>
                <DetailRow label={copy.planLeft} tone={plan.left < 0 ? "text-app-danger-text" : undefined}>
                    {money(plan.left)}
                </DetailRow>
            </dl>
        </Group>
    );
}

function SpendingSection({ detail, periodKey, plan }: { detail: BudgetDetail; periodKey: string; plan: PlanFigures }) {
    const copy = useIntlayer("dashboard-budget-detail");
    const names = useMonthNames();
    const money = useMoney();
    return (
        <Group title={copy.spending}>
            <dl>
                <DetailRow label={copy.thisMonth}>{money(detail.spent)}</DetailRow>
                <DetailRow label={copy.kpi.typicalMonth}>
                    {detail.typical.amount === null ? copy.none : money(detail.typical.amount)}
                </DetailRow>
                <DetailRow label={copy.kpi.monthPlan({ month: names.month(periodKey) })}>
                    {money(plan.planned)}
                </DetailRow>
                <DetailRow label={copy.kpi.limit} plain>
                    {copy.none}
                </DetailRow>
            </dl>
        </Group>
    );
}

function CategoryTotalsSection({ overview }: { overview: BudgetsOverview }) {
    const copy = useIntlayer("dashboard-budget-detail");
    const money = useMoney();
    const own = useOwnMoney();
    const categoryName = useCategoryName();
    const nameOf = (line: BudgetLine) =>
        line.customName ??
        (line.categoryId === null
            ? copy.overall.value
            : categoryName({ id: line.categoryId, name: line.categoryName }));
    if (overview.lines.length === 0) {
        return null;
    }
    return (
        <Group title={copy.categoryTotals}>
            <ul>
                {overview.lines.map((line) => (
                    <li
                        className="border-app-rule flex min-h-10.5 items-center justify-between gap-3 border-b py-2 last:border-b-0"
                        key={`${line.table}:${line.id}`}
                    >
                        <span className="flex min-w-0 items-center gap-2.25">
                            <Dot color={line.color} />
                            <span className="text-app-body min-w-0 [overflow-wrap:anywhere]">{nameOf(line)}</span>
                        </span>
                        <span className="dash-figure text-app-body shrink-0 text-end">
                            {line.standing.ownLimit ? own(line.standing.ownLimit) : money(line.effective)}
                        </span>
                    </li>
                ))}
            </ul>
        </Group>
    );
}

function HistorySection({ cadence, detail, showLeft }: { cadence: Cadence; detail: BudgetDetail; showLeft: boolean }) {
    const copy = useIntlayer("dashboard-budget-detail");
    const { ledger } = useDashboard();
    const money = useMoney();
    const label = useWindowNames().bar;
    const maxSpent = Math.max(1, ...detail.history.map((window) => window.spent));
    const top = maxSpent * 1.05;
    return (
        <Group aside={showLeft ? copy.spentLeft : copy.kpi.spent} title={copy.lastSix[cadence]}>
            <div
                className={cn(
                    "grid gap-x-2",
                    showLeft
                        ? "grid-cols-[49px_minmax(0,1fr)_auto_auto] @[26rem]:grid-cols-[54px_minmax(0,1fr)_82px_82px]"
                        : "grid-cols-[49px_minmax(0,1fr)_auto] @[26rem]:grid-cols-[54px_minmax(0,1fr)_82px]"
                )}
            >
                {detail.history.map((window) => {
                    const left = window.limit === null ? null : round(ledger, window.limit - window.spent);
                    const rowLabel = label(window.from, cadence);
                    return (
                        <div
                            className="border-app-rule text-app-label col-span-full grid min-h-9 grid-cols-subgrid items-center border-b last:border-b-0"
                            key={window.from}
                        >
                            <span className="text-muted-foreground truncate">{rowLabel}</span>
                            <BudgetMeter
                                className="h-1.5"
                                color={detail.color}
                                left={left}
                                limit={window.limit ?? top}
                                name={rowLabel}
                                spent={window.spent}
                            />
                            <span className="dash-figure text-end whitespace-nowrap">{money(window.spent)}</span>
                            {showLeft ? (
                                <span
                                    className={cn(
                                        "dash-figure text-end whitespace-nowrap",
                                        left !== null && left < 0 ? "text-app-danger-text" : ""
                                    )}
                                >
                                    {left === null ? "" : money(left)}
                                </span>
                            ) : null}
                        </div>
                    );
                })}
            </div>
        </Group>
    );
}

function TransactionsSection({ detail }: { detail: BudgetDetail }) {
    const copy = useIntlayer("dashboard-budget-detail");
    const { ledger } = useDashboard();
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const categoryName = useCategoryName();
    const installmentLabel = useInstallmentLabel();
    const rows = detail.rows.slice(0, RECENT_ROWS);
    const fallback = detail.categoryId === OVERALL ? null : categoryName({ id: detail.categoryId, name: detail.name });
    const search = useTransactionSearch(detail);
    const amountOf = (row: BudgetDetail["rows"][number]) => {
        const shown = shownOf(ledger, row);
        return money(-shown.amount, shown.currency);
    };
    const merchantOf = (row: BudgetDetail["rows"][number]) => {
        const note = row.note.trim();
        if (note !== "") {
            return note;
        }
        if (fallback !== null) {
            return fallback;
        }
        const name = ledger.categories.get(row.topId)?.name ?? "";
        return name === "" ? copy.none.value : categoryName({ id: row.topId, name });
    };
    return (
        <Group
            aside={
                <Link
                    className="text-app-ink text-app-label rounded-sm font-medium hover:underline"
                    search={search}
                    to="/transactions"
                    viewTransition={viewTransition("push-left")}
                >
                    {copy.viewAll}
                </Link>
            }
            title={copy.transactions}
        >
            {rows.length === 0 ? (
                <p className="text-muted-foreground text-app-body py-3" data-flow="none">
                    {copy.noSpending}
                </p>
            ) : (
                <ul data-flow="list">
                    {rows.map((row) => {
                        const { installment } = row;
                        const content = (
                            <>
                                <span className="shrink-0 whitespace-nowrap">{date.day(row.day)}</span>
                                <span className="flex min-w-0 flex-col">
                                    <span className="min-w-0 truncate">{merchantOf(row)}</span>
                                    {installment ? (
                                        <span className="text-muted-foreground text-app-caption block truncate">
                                            {installmentLabel(installment)}
                                        </span>
                                    ) : null}
                                </span>
                            </>
                        );
                        const linkClass =
                            "text-app-body flex min-w-0 flex-1 items-center gap-2 rounded-sm after:absolute after:inset-0";
                        return (
                            <li
                                className="border-app-rule relative flex min-h-9.5 items-center justify-between gap-3 border-b last:border-b-0"
                                data-flow={row.id}
                                key={row.key}
                            >
                                {installment ? (
                                    <Link
                                        className={linkClass}
                                        params={{ planId: installment.planId }}
                                        to="/installments/$planId"
                                        viewTransition={viewTransition("push-left")}
                                    >
                                        {content}
                                    </Link>
                                ) : (
                                    <Link
                                        className={linkClass}
                                        search={{ entry: row.id }}
                                        to="/transactions"
                                        viewTransition={viewTransition("push-left")}
                                    >
                                        {content}
                                    </Link>
                                )}
                                <span className="dash-figure text-app-body shrink-0 whitespace-nowrap">
                                    {amountOf(row)}
                                </span>
                            </li>
                        );
                    })}
                </ul>
            )}
        </Group>
    );
}

export function useChanged(key: string) {
    const [seen, setSeen] = useState(key);
    const [changed, setChanged] = useState(false);
    if (seen !== key) {
        setSeen(key);
        setChanged(true);
    }
    return changed ? "dissolve" : undefined;
}

function DetailLayout({
    header,
    history,
    kpis,
    leftOut,
    limit,
    pace,
    plan,
    transactions,
    viewKey,
}: {
    header: ReactNode;
    history: ReactNode;
    kpis: ReactNode;
    leftOut: number;
    limit: ReactNode | null;
    pace: ReactNode | null;
    plan: ReactNode | null;
    transactions: ReactNode;
    viewKey: string;
}) {
    const motion = useChanged(viewKey);
    return (
        <main
            className="@container flex min-h-full min-w-0 flex-col px-4 pb-6 sm:px-6 lg:min-h-(--app-page)"
            ref={reflow}
        >
            <div className="border-app-rule border-b">{header}</div>
            <LeftOutNote count={leftOut} />
            <div className="mt-5 flex min-w-0 flex-1 flex-col gap-5" data-motion={motion} key={viewKey}>
                {kpis}
                <div className="flex min-w-0 flex-col gap-5 @[54rem]:grid @[54rem]:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] @[54rem]:gap-x-8 @[54rem]:gap-y-0">
                    <div className="contents @[54rem]:flex @[54rem]:min-w-0 @[54rem]:flex-col @[54rem]:gap-5">
                        {pace ? (
                            <div className="order-1 @[54rem]:order-0" data-flow="pace">
                                {pace}
                            </div>
                        ) : null}
                        <div className="order-5 @[54rem]:order-0" data-flow="entries">
                            {transactions}
                        </div>
                    </div>
                    <div className="contents @[54rem]:flex @[54rem]:min-w-0 @[54rem]:flex-col @[54rem]:gap-5">
                        {limit ? (
                            <div className="order-2 @[54rem]:order-0" data-flow="limit">
                                {limit}
                            </div>
                        ) : null}
                        {plan ? (
                            <div className="order-3 @[54rem]:order-0" data-flow="plan">
                                {plan}
                            </div>
                        ) : null}
                        <div className="order-4 @[54rem]:order-0" data-flow="history">
                            {history}
                        </div>
                    </div>
                </div>
            </div>
        </main>
    );
}

function openForecast(ledger: Pick<Ledger, "currency" | "today">, detail: BudgetDetail) {
    if (detail.phase !== "current" || detail.spent <= 0) {
        return null;
    }
    const pace = linePace(
        {
            effectiveLimit: Number.POSITIVE_INFINITY,
            from: detail.window.from,
            spent: detail.spent,
            to: detail.window.to,
        },
        ledger.today
    );
    return pace.projected === null ? null : round(ledger, pace.projected);
}

const leftOutBack = (detail: BudgetDetail) => detail.history.flatMap((window) => window.leftOut);

function CategoryPage({
    detail,
    nav,
    periodKey,
}: {
    detail: BudgetDetail;
    nav: ReturnType<typeof useBudgetPeers>;
    periodKey: string;
}) {
    const { ledger } = useDashboard();
    const categoryName = useCategoryName();
    const range = useRangeLabel();
    const plan = useCategoryPlan(detail.categoryId, periodKey);
    const name = detail.line?.customName ?? categoryName({ id: detail.categoryId, name: detail.name });
    const { line } = detail;
    const cadence = line ? cadenceOf(line.budget.type) : "month";
    const search = useTransactionSearch(detail);
    const chartTitle = cadence === "month" ? undefined : range(detail.window.from, detail.window.to);
    const pace =
        detail.phase === "ahead" ? null : (
            <PaceSection
                detail={detail}
                forecast={line ? line.forecast : openForecast(ledger, detail)}
                limit={line ? line.standing.effectiveLimit : null}
                spent={detail.spent}
                title={chartTitle}
            />
        );
    return (
        <DetailLayout
            header={<DetailHeader categoryId={detail.categoryId} line={line} name={name} nav={nav} search={search} />}
            history={<HistorySection cadence={cadence} detail={detail} showLeft={line !== null} />}
            kpis={
                line ? (
                    <LineKpis detail={detail} isOverall={false} line={line} periodKey={periodKey} plan={plan} />
                ) : (
                    <OpenKpis detail={detail} />
                )
            }
            leftOut={leftOutOf(line ? [line.standing] : [], leftOutBack(detail))}
            limit={line ? <LimitSection line={line} /> : null}
            pace={pace}
            plan={
                line ? (
                    <PlanSection plan={plan} periodKey={periodKey} />
                ) : (
                    <SpendingSection detail={detail} periodKey={periodKey} plan={plan} />
                )
            }
            transactions={<TransactionsSection detail={detail} />}
            viewKey={detail.categoryId}
        />
    );
}

function OverallLinePage({
    detail,
    line,
    nav,
    periodKey,
}: {
    detail: BudgetDetail;
    line: BudgetLine;
    nav: ReturnType<typeof useBudgetPeers>;
    periodKey: string;
}) {
    const copy = useIntlayer("dashboard-budget-detail");
    const cadence = cadenceOf(line.budget.type);
    const search = useTransactionSearch(detail);
    const pace =
        detail.phase === "ahead" ? null : (
            <PaceSection
                detail={detail}
                forecast={line.forecast}
                limit={line.standing.effectiveLimit}
                spent={detail.spent}
            />
        );
    return (
        <DetailLayout
            header={
                <DetailHeader categoryId={OVERALL} line={line} name={copy.overall.value} nav={nav} search={search} />
            }
            history={<HistorySection cadence={cadence} detail={detail} showLeft />}
            kpis={<LineKpis detail={detail} isOverall line={line} periodKey={periodKey} />}
            leftOut={leftOutOf([line.standing], leftOutBack(detail))}
            limit={<LimitSection line={line} />}
            pace={pace}
            plan={null}
            transactions={<TransactionsSection detail={detail} />}
            viewKey={OVERALL}
        />
    );
}

function AllBudgetsPage({
    detail,
    nav,
    overview,
}: {
    detail: BudgetDetail;
    nav: ReturnType<typeof useBudgetPeers>;
    overview: BudgetsOverview;
}) {
    const copy = useIntlayer("dashboard-budget-detail");
    const search = useTransactionSearch(detail);
    const pace =
        detail.phase === "ahead" ? null : (
            <PaceSection
                detail={detail}
                forecast={overview.pace?.forecast ?? null}
                limit={overview.totals.limits}
                spent={detail.spent}
            />
        );
    return (
        <DetailLayout
            header={
                <DetailHeader categoryId={OVERALL} line={null} name={copy.allBudgets.value} nav={nav} search={search} />
            }
            history={<HistorySection cadence="month" detail={detail} showLeft />}
            kpis={<AggregateKpis detail={detail} overview={overview} />}
            leftOut={leftOutOf(
                overview.lines.map((line) => line.standing),
                leftOutBack(detail)
            )}
            limit={<CategoryTotalsSection overview={overview} />}
            pace={pace}
            plan={null}
            transactions={<TransactionsSection detail={detail} />}
            viewKey={OVERALL}
        />
    );
}

function NotFound() {
    const copy = useIntlayer("dashboard-budget-detail");
    const { title } = useIntlayer("dashboard-budgets");
    return (
        <main className="min-w-0 px-4 pb-5 sm:px-6">
            <PageBar title={title} />
            <SlotNotFound
                back="/budgets"
                label={copy.back}
                search
                title={copy.notFound}
                viewTransition={viewTransition("push-left", { back: true })}
            />
        </main>
    );
}

export function DetailPage({ categoryId }: { categoryId: string }) {
    const { ledger } = useDashboard();
    const { period } = useBudgetMonth();
    const nav = useBudgetPeers(categoryId);
    if (categoryId === OVERALL) {
        const detail = overallDetail(ledger, period);
        if (detail?.line) {
            return <OverallLinePage detail={detail} line={detail.line} nav={nav} periodKey={period.key} />;
        }
        const overview = budgetsOverview(ledger, period);
        if (!headline(overview).known) {
            // No limit here has a rate, so Budgets has no All budgets to open. Its old `budget` param would lead back.
            return <Navigate replace search={(prev) => ({ ...prev, budget: undefined })} to="/budgets" />;
        }
        return <AllBudgetsPage detail={allBudgetsDetail(ledger, period)} nav={nav} overview={overview} />;
    }
    const detail = budgetDetail(ledger, categoryId, period);
    if (!detail) {
        return <NotFound />;
    }
    return <CategoryPage detail={detail} nav={nav} periodKey={period.key} />;
}

export function BudgetDetailScreen({ categoryId }: { categoryId: string }) {
    return (
        <BudgetFlowsProvider>
            <DetailPage categoryId={categoryId} />
        </BudgetFlowsProvider>
    );
}
