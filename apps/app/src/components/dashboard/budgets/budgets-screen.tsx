import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { Link, Navigate } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useAccountFlows } from "@/components/dashboard/accounts/flows";
import { useCategoryName, useDateFormat, useWholeMoney } from "@/components/dashboard/home/format";
import { LeftOutNote } from "@/components/dashboard/left-out-note";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { PageBar } from "@/components/dashboard/shell/page-bar";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { daysBetween } from "@/lib/ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";
import { reflow } from "@/lib/reflow";
import { cn } from "@/lib/utils";

import { ChangingAmount } from "../changing-money";
import {
    Dot,
    ForecastCell,
    MonthStepper,
    PaceChart,
    RowMenu,
    StatusText,
    useBudgetMonth,
    useMonthNames,
    useMoney,
} from "./bud";
import { DetailPage, useChanged } from "./budget-detail";
import { BudgetFlowsProvider } from "./budget-flows";
import { BudgetMeter, TodayLabel } from "./budget-meter";
import { cadenceOf } from "./cadence";
import { useBudgetFlows } from "./flow-context";
import { todayShareOf } from "./meter-share";
import { budgetsOverview, headline, leftOutOf, liveMainBudget, statusFor } from "./model";
import type { BudgetLine, BudgetsOverview, OpenLine } from "./model";
import { BUDGET_TABS, OPEN_PREFIX, OVERALL, tabOf } from "./search";
import type { BudgetTab, BudgetsSearch, SetBudgetsSearch } from "./search";

const TAB_TRIGGER =
    "text-app-label text-muted-foreground data-selected:text-app-ink hover:text-app-ink h-11 flex-none gap-1.5 rounded-none border-0 bg-transparent px-0 font-medium shadow-none";
const TAB_COUNT = "text-muted-foreground text-app-caption font-mono font-normal tabular-nums";
const HEAD_ROW = "border-app-rule h-9";
const HEAD_CELL = "text-muted-foreground text-app-label h-9 px-0 font-medium";
const OPEN_ACTION =
    "text-app-ink opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100";
const NAME_LINK =
    "flex min-w-0 items-center gap-2.25 text-start text-app-body font-medium outline-none after:absolute after:inset-0 after:z-1 after:rounded-app-sm focus-visible:after:outline-app-focus focus-visible:after:outline-2 focus-visible:after:-outline-offset-2";

const stagger = (index: number) => ({ animationDelay: `${Math.min(index, 5) * 20}ms` });

function legacyDetailParam(ledger: ReturnType<typeof useDashboard>["ledger"], id: string | undefined) {
    if (!id) {
        return null;
    }
    if (id === OVERALL) {
        return OVERALL;
    }
    if (id.startsWith(OPEN_PREFIX)) {
        return id.slice(OPEN_PREFIX.length);
    }
    const budget = ledger.books.budgets.find((row) => row.deletedAt === null && row.localId === id);
    if (budget?.categoryId) {
        return budget.categoryId;
    }
    const main = liveMainBudget(ledger);
    return main?.localId === id ? OVERALL : null;
}

function detailParams(categoryId: string | null) {
    return { categoryId: categoryId ?? OVERALL };
}

function PlanButton() {
    const copy = useIntlayer("dashboard-budgets");
    return (
        <Button
            className="text-app-body font-medium"
            render={<Link search={(prev) => prev} to="/budgets/plan" viewTransition={viewTransition("push-left")} />}
            variant="ghost"
        >
            {copy.annualPlan}
        </Button>
    );
}

function NewBudgetMenu() {
    const copy = useIntlayer("dashboard-budgets");
    const { open } = useBudgetFlows();
    const { ledger } = useDashboard();
    const overall = liveMainBudget(ledger);
    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={
                    <Button size="default" type="button">
                        <HugeiconsIcon icon={Add01Icon} size={16} strokeWidth={2} />
                        {copy.newBudget}
                    </Button>
                }
            />
            <DropdownMenuContent align="end" className="w-56" sideOffset={4}>
                <DropdownMenuItem onClick={() => open({ categoryId: null, kind: "new" })}>
                    {copy.menu.category}
                </DropdownMenuItem>
                {overall ? (
                    <>
                        <DropdownMenuItem onClick={() => open({ budgetId: overall.localId, kind: "edit" })}>
                            {copy.menu.editOverall}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                            onClick={() => open({ budgetId: overall.localId, kind: "delete" })}
                            variant="destructive"
                        >
                            {copy.menu.deleteOverall}
                        </DropdownMenuItem>
                    </>
                ) : (
                    <DropdownMenuItem onClick={() => open({ kind: "overall" })}>{copy.menu.overall}</DropdownMenuItem>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

function Hero({ model }: { model: BudgetsOverview }) {
    const copy = useIntlayer("dashboard-budgets");
    const { ledger } = useDashboard();
    const { open } = useBudgetFlows();
    const money = useMoney();
    const names = useMonthNames();
    const date = useDateFormat();
    const { whole } = useWholeMoney(ledger.currency);
    const { pace, phase, period } = model;
    const window = pace?.window ?? period;
    const { known, left, limit, over, spent } = headline(model);
    let label: ReactNode = copy.month.leftToSpend;
    let value = money(left);
    let tone = "";
    let sub: ReactNode = null;
    let verdict: ReactNode = null;
    if (phase === "closed") {
        label = over ? copy.month.closedOver : copy.month.closedUnder;
        value = money(Math.abs(left));
        tone = over ? "text-app-danger-text" : "";
        sub = names.long(period.key);
    } else if (phase === "ahead") {
        label = copy.month.plannedLimit;
        value = money(limit);
        sub = names.long(period.key);
    } else if (over) {
        label = copy.month.overLimit;
        value = money(-left);
        tone = "text-app-danger-text";
    } else if (pace?.leftPerDay !== null && pace?.leftPerDay !== undefined) {
        sub =
            pace.daysLeft === 1
                ? copy.month.perDayOne({ amount: money(pace.leftPerDay) })
                : copy.month.perDay({ amount: money(pace.leftPerDay), count: pace.daysLeft });
    }
    if (phase === "current" && pace?.forecast !== null && pace?.forecast !== undefined) {
        const diff = pace.forecast - limit;
        verdict = (
            <span className={diff > 0 ? "text-app-warn" : ""}>
                {copy.month.projected} ·{" "}
                {diff > 0
                    ? copy.month.overBy({ amount: money(diff), date: date.day(window.to) })
                    : copy.month.leftBy({ amount: money(Math.abs(diff)), date: date.day(window.to) })}
            </span>
        );
    }
    const overallBudget = model.overall;
    const action = overallBudget ? (
        <Button
            render={
                <Link
                    params={detailParams(null)}
                    search={(prev) => prev}
                    to="/budgets/$categoryId"
                    viewTransition={viewTransition("push-left")}
                />
            }
            size="sm"
            variant="outline"
        >
            {copy.month.viewOverall}
        </Button>
    ) : (
        <Button onClick={() => open({ kind: "overall" })} size="sm" type="button" variant="outline">
            {copy.month.setOverall}
        </Button>
    );
    // Without a rate there is no figure to show and nothing to chart.
    if (!known) {
        return <section className="border-app-rule border-b py-2">{action}</section>;
    }
    return (
        <section className="border-app-rule grid min-w-0 gap-5 border-b pb-5 @[54rem]:grid-cols-[minmax(0,36%)_minmax(0,1fr)] @[54rem]:items-center @[54rem]:gap-7">
            <div className="min-w-0">
                <h2 className="text-app-heading leading-6 font-[550] tracking-tight">{label}</h2>
                <p
                    aria-live="polite"
                    className={`dash-figure text-app-display mt-1.5 font-[550] tracking-tight tabular-nums ${tone}`}
                >
                    <ChangingAmount>{value}</ChangingAmount>
                </p>
                {sub ? <p className="text-muted-foreground text-app-body mt-1">{sub}</p> : null}
                {verdict || action ? (
                    <div className="mt-4 flex flex-wrap items-center gap-3">
                        {action}
                        {verdict ? (
                            <span className="text-app-label" data-flow={`verdict:${period.key}`} key={period.key}>
                                {verdict}
                            </span>
                        ) : null}
                    </div>
                ) : null}
            </div>
            <div className="min-w-0">
                <div className="mb-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                    <code className="dash-figure text-app-body text-app-ink">
                        {money(spent)} / {money(limit)}
                    </code>
                    <div className="text-muted-foreground text-app-caption flex items-center gap-x-4 gap-y-1">
                        <span className="flex items-center gap-1.5">
                            <i aria-hidden className="bg-app-ink block h-0.5 w-4 rounded-full" />
                            {copy.kpi.spent}
                        </span>
                        <span className="flex items-center gap-1.5">
                            <i aria-hidden className="border-app-muted block w-4 border-t border-dashed" />
                            {copy.pace.even}
                        </span>
                    </div>
                </div>
                <PaceChart
                    currency={ledger.currency}
                    daily={pace?.daily ?? []}
                    forecast={phase === "current" ? (pace?.forecast ?? null) : null}
                    from={window.from}
                    label={copy.pace.chart.value}
                    limit={limit}
                    today={ledger.today}
                    total={daysBetween(window.from, window.to) + 1}
                />
                <span className="sr-only">{whole(left)}</span>
            </div>
        </section>
    );
}

function useLineText(line: BudgetLine, model: BudgetsOverview) {
    const copy = useIntlayer("dashboard-budgets");
    const money = useMoney();
    const { money: moneyIn } = useDisplayFormat();
    const { ownLimit } = line.standing;
    const limitText = ownLimit ? moneyIn(ownLimit.amount, ownLimit.currency) : money(line.effective);
    const categoryName = useCategoryName();
    const name =
        line.customName ??
        (line.categoryId === null
            ? copy.month.overall.value
            : categoryName({ id: line.categoryId, name: line.categoryName }));
    const cadence = copy.budgetLine.cadence[cadenceOf(line.budget.type)];
    let note: string = cadence.value;
    if (line.status === "notStarted" && line.standing.from > model.period.from && line.standing.spent === 0) {
        note = copy.budgetLine.starts({ date: line.standing.from }).value;
    } else if (line.carry !== 0) {
        const amount = money(line.carry, undefined, "always");
        note =
            model.phase === "ahead"
                ? copy.month.projectedCarry({ cadence: cadence.value, amount }).value
                : copy.month.carried({ cadence: cadence.value, amount }).value;
    }
    return { copy, limitText, money, name, note };
}

/** What a limit has left, or by how much it is over: the bar stops at the limit, so only this says it. */
function LeftAmount({ left }: { left: number }) {
    const { status } = useIntlayer("dashboard-budgets");
    const money = useMoney();
    return left < 0 ? status.over({ amount: money(-left) }) : money(left);
}

function LineRow({
    index,
    line,
    model,
    todayShare,
}: {
    index: number;
    line: BudgetLine;
    model: BudgetsOverview;
    todayShare: number | null;
}) {
    const { limitText, money, name, note } = useLineText(line, model);
    const left = line.standing.remaining;
    const current = model.phase === "current";
    return (
        <TableRow
            className="app-rise-in group relative h-14 border-b"
            data-flow={`wide:${line.id}`}
            style={stagger(index)}
        >
            <TableCell className="ps-2.5 pe-2 align-middle">
                <Link
                    className={NAME_LINK}
                    params={detailParams(line.categoryId)}
                    search={(prev) => prev}
                    to="/budgets/$categoryId"
                    viewTransition={viewTransition("push-left")}
                >
                    <Dot color={line.color} />
                    <span className="min-w-0 [overflow-wrap:anywhere] whitespace-normal">
                        <b className="block font-medium">{name}</b>
                        <small className="text-muted-foreground text-app-caption block">{note}</small>
                    </span>
                </Link>
            </TableCell>
            <TableCell className="px-2 align-middle">
                {line.standing.ownLimit ? null : (
                    <BudgetMeter
                        color={line.color}
                        left={left}
                        limit={line.effective}
                        name={name}
                        spent={line.standing.spent}
                        todayShare={todayShare}
                    />
                )}
            </TableCell>
            <TableCell align="end" className="dash-figure px-2 align-middle whitespace-nowrap">
                {money(line.standing.spent)}
            </TableCell>
            <TableCell align="end" className="dash-figure px-2 align-middle whitespace-nowrap">
                {limitText}
            </TableCell>
            <TableCell
                align="end"
                className={cn(
                    "dash-figure px-2 align-middle",
                    left < 0 ? "text-app-danger-text text-balance" : "whitespace-nowrap"
                )}
            >
                {line.standing.ownLimit ? null : <LeftAmount left={left} />}
            </TableCell>
            {current ? (
                <TableCell align="end" className="px-2 align-middle">
                    <ForecastCell
                        amount={money(line.forecast ?? line.standing.spent)}
                        status={
                            line.standing.ownLimit ? null : <StatusText outDate={line.outDate} status={line.status} />
                        }
                    />
                </TableCell>
            ) : (
                <TableCell align="end" className="text-app-label px-2 align-middle">
                    {line.standing.ownLimit ? null : (
                        <StatusText
                            outDate={line.outDate}
                            projected={model.phase === "ahead" && line.carry !== 0}
                            status={line.status}
                        />
                    )}
                </TableCell>
            )}
            <TableCell className="relative z-10 pe-1.5 text-end align-middle">
                <LimitRowMenu line={line} name={name} />
            </TableCell>
        </TableRow>
    );
}

function CompactLine({
    index,
    labelled,
    line,
    model,
    todayShare,
}: {
    index: number;
    /** Whether this row's bar carries the word "Today" for the list. */
    labelled: boolean;
    line: BudgetLine;
    model: BudgetsOverview;
    todayShare: number | null;
}) {
    const { copy, limitText, money, name } = useLineText(line, model);
    const left = line.standing.remaining;
    return (
        <li
            className="app-rise-in border-app-rule relative border-b py-3"
            data-flow={`phone:${line.id}`}
            style={stagger(index)}
        >
            <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-2.25">
                    <span className="mt-1.5 flex-none">
                        <Dot color={line.color} />
                    </span>
                    <Link
                        className={NAME_LINK}
                        params={detailParams(line.categoryId)}
                        search={(prev) => prev}
                        to="/budgets/$categoryId"
                        viewTransition={viewTransition("push-left")}
                    >
                        {name}
                    </Link>
                </div>
                <span className="relative z-10 -me-1.5 shrink-0">
                    <LimitRowMenu line={line} name={name} />
                </span>
            </div>
            <div className="mt-1 flex items-start justify-between gap-3">
                <p className="dash-figure text-app-body min-w-0 whitespace-nowrap">
                    {money(line.standing.spent)} / {limitText}
                </p>
                {line.standing.ownLimit ? null : (
                    <p className="text-app-label shrink-0 text-end">
                        <StatusText
                            outDate={line.outDate}
                            projected={model.phase === "ahead" && line.carry !== 0}
                            status={line.status}
                        />
                    </p>
                )}
            </div>
            {line.standing.ownLimit ? null : (
                <>
                    <p className={cn("dash-figure text-app-label mt-0.5", left < 0 && "text-app-danger-text")}>
                        {left < 0 ? null : <>{copy.kpi.left} </>}
                        <LeftAmount left={left} />
                    </p>
                    <div className="mt-2">
                        {labelled && todayShare !== null ? (
                            <TodayLabel className="text-app-caption mb-2.5" share={todayShare} />
                        ) : null}
                        <BudgetMeter
                            color={line.color}
                            left={left}
                            limit={line.effective}
                            name={name}
                            spent={line.standing.spent}
                            todayShare={todayShare}
                        />
                    </div>
                </>
            )}
        </li>
    );
}

function LimitRowMenu({ line, name }: { line: BudgetLine; name: string }) {
    const copy = useIntlayer("dashboard-budgets");
    const { open } = useBudgetFlows();
    return (
        <RowMenu label={copy.menu.more({ name }).value}>
            <DropdownMenuItem
                render={
                    <Link
                        params={detailParams(line.categoryId)}
                        search={(prev) => prev}
                        to="/budgets/$categoryId"
                        viewTransition={viewTransition("push-left")}
                    />
                }
            >
                {line.categoryId === null ? copy.menu.openOverall : copy.menu.openCategory}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => open({ budgetId: line.id, kind: "edit" })}>
                {copy.menu.editLimit}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => open({ budgetId: line.id, kind: "delete" })} variant="destructive">
                {copy.menu.deleteLimit}
            </DropdownMenuItem>
        </RowMenu>
    );
}

function AllRow({ index, model, todayShare }: { index: number; model: BudgetsOverview; todayShare: number | null }) {
    const copy = useIntlayer("dashboard-budgets");
    const { ledger } = useDashboard();
    const money = useMoney();
    const { left, limit, over, spent } = headline(model);
    const current = model.phase === "current";
    const { pace } = model;
    const status = statusFor(model.phase, limit, spent, ledger.currency, over);
    return (
        <TableRow className="app-rise-in group relative h-14 border-b" data-flow="wide:all" style={stagger(index)}>
            <TableCell className="ps-2.5 pe-2 align-middle">
                <Link
                    className={NAME_LINK}
                    params={detailParams(null)}
                    search={(prev) => prev}
                    to="/budgets/$categoryId"
                    viewTransition={viewTransition("push-left")}
                >
                    <Dot color="var(--color-app-muted)" />
                    <span className="min-w-0 [overflow-wrap:anywhere] whitespace-normal">
                        <b className="block font-medium">{copy.allBudgets}</b>
                        <small className="text-muted-foreground text-app-caption block">
                            {copy.month.categoryLimits}
                        </small>
                    </span>
                </Link>
            </TableCell>
            <TableCell className="px-2 align-middle">
                <BudgetMeter
                    color="var(--color-app-muted)"
                    left={left}
                    limit={limit}
                    name={copy.allBudgets.value}
                    spent={spent}
                    todayShare={todayShare}
                />
            </TableCell>
            <TableCell align="end" className="dash-figure px-2 align-middle whitespace-nowrap">
                {money(spent)}
            </TableCell>
            <TableCell align="end" className="dash-figure px-2 align-middle whitespace-nowrap">
                {money(limit)}
            </TableCell>
            <TableCell
                align="end"
                className={cn(
                    "dash-figure px-2 align-middle",
                    left < 0 ? "text-app-danger-text text-balance" : "whitespace-nowrap"
                )}
            >
                <LeftAmount left={left} />
            </TableCell>
            {current ? (
                <TableCell align="end" className="px-2 align-middle">
                    <ForecastCell
                        amount={money(pace?.forecast ?? spent)}
                        status={<StatusText outDate={pace?.outDate ?? null} status={status} />}
                    />
                </TableCell>
            ) : (
                <TableCell align="end" className="text-app-label px-2 align-middle">
                    <StatusText status={status} />
                </TableCell>
            )}
            <TableCell className="relative z-10 pe-1.5 text-end align-middle">
                <AllRowMenu />
            </TableCell>
        </TableRow>
    );
}

function AllRowMenu() {
    const copy = useIntlayer("dashboard-budgets");
    const { open } = useBudgetFlows();
    return (
        <RowMenu label={copy.menu.more({ name: copy.allBudgets.value }).value}>
            <DropdownMenuItem onClick={() => open({ kind: "overall" })}>{copy.month.setOverall}</DropdownMenuItem>
        </RowMenu>
    );
}

function CompactAll({
    index,
    model,
    todayShare,
}: {
    index: number;
    model: BudgetsOverview;
    todayShare: number | null;
}) {
    const copy = useIntlayer("dashboard-budgets");
    const { ledger } = useDashboard();
    const money = useMoney();
    const { left, limit, over, spent } = headline(model);
    const { pace } = model;
    const status = statusFor(model.phase, limit, spent, ledger.currency, over);
    return (
        <li className="app-rise-in border-app-rule relative border-b py-3" data-flow="phone:all" style={stagger(index)}>
            <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-2.25">
                    <span className="mt-1.5 flex-none">
                        <Dot color="var(--color-app-muted)" />
                    </span>
                    <Link
                        className={NAME_LINK}
                        params={detailParams(null)}
                        search={(prev) => prev}
                        to="/budgets/$categoryId"
                        viewTransition={viewTransition("push-left")}
                    >
                        {copy.allBudgets}
                    </Link>
                </div>
                <span className="relative z-10 -me-1.5 shrink-0">
                    <AllRowMenu />
                </span>
            </div>
            <div className="mt-1 flex items-start justify-between gap-3">
                <p className="dash-figure text-app-body min-w-0 whitespace-nowrap">
                    {money(spent)} / {money(limit)}
                </p>
                <p className="text-app-label shrink-0 text-end">
                    <StatusText outDate={pace?.outDate ?? null} status={status} />
                </p>
            </div>
            <p className={cn("dash-figure text-app-label mt-0.5", left < 0 && "text-app-danger-text")}>
                {left < 0 ? null : <>{copy.kpi.left} </>}
                <LeftAmount left={left} />
            </p>
            <div className="mt-2">
                {todayShare === null ? null : <TodayLabel className="text-app-caption mb-2.5" share={todayShare} />}
                <BudgetMeter
                    color="var(--color-app-muted)"
                    left={left}
                    limit={limit}
                    name={copy.allBudgets.value}
                    spent={spent}
                    todayShare={todayShare}
                />
            </div>
        </li>
    );
}

function ColumnHeads({ current, todayShare }: { current: boolean; todayShare: number | null }) {
    const copy = useIntlayer("dashboard-budgets");
    return (
        <TableHeader>
            <TableRow className={HEAD_ROW}>
                <TableHead className={`${HEAD_CELL} ps-2.5`}>{copy.columns.category}</TableHead>
                <TableHead className={`${HEAD_CELL} px-2`}>
                    {todayShare === null ? (
                        copy.month.used
                    ) : (
                        <TodayLabel share={todayShare}>{copy.month.used}</TodayLabel>
                    )}
                </TableHead>
                <TableHead align="end" className={`${HEAD_CELL} px-2`}>
                    {copy.columns.spent}
                </TableHead>
                <TableHead align="end" className={`${HEAD_CELL} px-2`}>
                    {copy.columns.limit}
                </TableHead>
                <TableHead align="end" className={`${HEAD_CELL} px-2`}>
                    {copy.columns.left}
                </TableHead>
                {current ? (
                    <TableHead align="end" className={`${HEAD_CELL} px-2`}>
                        <span className="grid grid-cols-[minmax(0,1fr)_7.5rem] items-center gap-2">
                            <span>{copy.side.forecast}</span>
                            <span>{copy.month.atThisPace}</span>
                        </span>
                    </TableHead>
                ) : (
                    <TableHead align="end" className={`${HEAD_CELL} px-2`}>
                        {copy.columns.status}
                    </TableHead>
                )}
                <TableHead className={`${HEAD_CELL} pe-1.5`} />
            </TableRow>
        </TableHeader>
    );
}

function Ledger({
    lines,
    model,
    showHead = true,
}: {
    lines: readonly BudgetLine[];
    model: BudgetsOverview;
    showHead?: boolean;
}) {
    const { ledger } = useDashboard();
    const current = model.phase === "current";
    if (!showHead && lines.length === 0) {
        return null;
    }
    if (showHead && !model.overall && lines.length === 0) {
        return null;
    }
    // Without a rate for any limit there is nothing to add up.
    const withHead = showHead && (model.overall !== null || headline(model).known);
    const offset = withHead ? 1 : 0;
    const markOf = ({ standing }: BudgetLine) =>
        standing.ownLimit ? null : todayShareOf(standing, ledger.today, model.period);
    const marks = lines.map(markOf);
    let compactHead: ReactNode = null;
    let tableHead: ReactNode = null;
    if (withHead) {
        const { overall } = model;
        const mark = overall
            ? markOf(overall)
            : todayShareOf(model.pace?.window ?? model.period, ledger.today, model.period);
        marks.unshift(mark);
        if (overall) {
            compactHead = <CompactLine index={0} labelled line={overall} model={model} todayShare={mark} />;
            tableHead = <LineRow index={0} line={overall} model={model} todayShare={mark} />;
        } else {
            compactHead = <CompactAll index={0} model={model} todayShare={mark} />;
            tableHead = <AllRow index={0} model={model} todayShare={mark} />;
        }
    }
    // The word "Today" goes over the first bar that has a marker: lines can run on different windows.
    const labelAt = marks.findIndex((mark) => mark !== null);
    return (
        <div className="min-w-0">
            <ul className="min-w-0 @[54.5rem]:hidden">
                {compactHead}
                {lines.map((line, index) => (
                    <CompactLine
                        index={index + offset}
                        key={`${line.table}:${line.id}`}
                        labelled={index + offset === labelAt}
                        line={line}
                        model={model}
                        todayShare={marks[index + offset] ?? null}
                    />
                ))}
            </ul>
            <div className="hidden min-w-0 @[54.5rem]:block">
                <Table className="table-fixed border-collapse">
                    <colgroup>
                        <col className="w-[20%]" />
                        <col className="w-[15%]" />
                        <col className="w-[10%]" />
                        <col className="w-[10%]" />
                        <col className="w-[13%]" />
                        <col className="w-[27%]" />
                        <col className="w-[5%]" />
                    </colgroup>
                    <ColumnHeads current={current} todayShare={marks[labelAt] ?? null} />
                    <TableBody>
                        {tableHead}
                        {lines.map((line, index) => (
                            <LineRow
                                index={index + offset}
                                key={`${line.table}:${line.id}`}
                                line={line}
                                model={model}
                                todayShare={marks[index + offset] ?? null}
                            />
                        ))}
                    </TableBody>
                </Table>
            </div>
        </div>
    );
}

function OpenRowMenu({ line }: { line: OpenLine }) {
    const copy = useIntlayer("dashboard-budgets");
    const { open } = useBudgetFlows();
    return (
        <RowMenu label={copy.menu.more({ name: line.name }).value}>
            <DropdownMenuItem
                render={
                    <Link
                        params={{ categoryId: line.categoryId }}
                        search={(prev) => prev}
                        to="/budgets/$categoryId"
                        viewTransition={viewTransition("push-left")}
                    />
                }
            >
                {copy.menu.openCategory}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => open({ categoryId: line.categoryId, kind: "new" })}>
                {copy.month.setLimit}
            </DropdownMenuItem>
        </RowMenu>
    );
}

function OpenRow({ line }: { line: OpenLine }) {
    const copy = useIntlayer("dashboard-budgets");
    const { open } = useBudgetFlows();
    const money = useMoney();
    const categoryName = useCategoryName();
    const name = categoryName({ id: line.categoryId, name: line.name });
    return (
        <div className="group border-app-rule relative flex min-w-0 items-center gap-3 border-b py-2.5">
            <Link
                className="text-app-body after:rounded-app-sm focus-visible:after:outline-app-focus flex min-w-0 flex-1 items-center gap-2.25 font-medium outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2"
                params={{ categoryId: line.categoryId }}
                search={(prev) => prev}
                to="/budgets/$categoryId"
                viewTransition={viewTransition("push-left")}
            >
                <Dot color={line.color} />
                <span className="min-w-0 [overflow-wrap:anywhere] whitespace-normal">{name}</span>
            </Link>
            <span className="dash-figure text-app-body shrink-0 whitespace-nowrap">{money(line.spent)}</span>
            <span className="flex w-22.5 shrink-0 justify-end">
                <Button
                    className={`${OPEN_ACTION} relative z-10`}
                    onClick={() => open({ categoryId: line.categoryId, kind: "new" })}
                    size="sm"
                    type="button"
                    variant="ghost"
                >
                    {copy.month.setLimit}
                </Button>
            </span>
            <span className="relative z-10 shrink-0">
                <OpenRowMenu line={line} />
            </span>
        </div>
    );
}

function WithoutLimit({ model, onOpenAll }: { model: BudgetsOverview; onOpenAll: () => void }) {
    const copy = useIntlayer("dashboard-budgets");
    const shown = model.open.slice(0, 4);
    if (shown.length === 0) {
        return null;
    }
    return (
        <section className="mt-5 min-w-0" data-flow="open">
            <div className="flex items-center justify-between gap-3">
                <h2 className="text-app-heading leading-6 font-[550] tracking-tight">{copy.month.withoutLimit}</h2>
                <Button onClick={onOpenAll} size="sm" type="button" variant="ghost">
                    {copy.month.viewAll({ count: model.open.length })}
                </Button>
            </div>
            <ul className="mt-1 grid min-w-0 gap-x-5 @[36rem]:grid-cols-2">
                {shown.map((line) => (
                    <li
                        className="min-w-0 @max-[36rem]:[&:nth-child(n+3)]:hidden"
                        data-flow={`open:${line.categoryId}`}
                        key={line.categoryId}
                    >
                        <OpenRow line={line} />
                    </li>
                ))}
            </ul>
        </section>
    );
}

function OpenList({ open }: { open: readonly OpenLine[] }) {
    return (
        <ul className="min-w-0">
            {open.map((line) => (
                <li className="min-w-0" data-flow={`open:${line.categoryId}`} key={line.categoryId}>
                    <OpenRow line={line} />
                </li>
            ))}
        </ul>
    );
}

function FooterTotals({ model }: { model: BudgetsOverview }) {
    const copy = useIntlayer("dashboard-budgets");
    const money = useMoney();
    const items = [
        { label: copy.month.budgeted, value: money(model.totals.budgeted), total: false },
        { label: copy.month.withoutLimit, value: money(model.totals.open), total: false },
        { label: copy.month.uncategorized, value: money(model.totals.uncategorized), total: false },
        { label: copy.footer.total, value: money(model.totals.total), total: true },
    ];
    return (
        <>
            <div
                className="text-app-label hidden flex-wrap items-center justify-end gap-x-7 gap-y-1 py-4 @[40rem]:flex"
                data-flow="wide:totals"
            >
                {items.map((item) => (
                    <span
                        className={item.total ? "text-app-ink font-medium" : "text-muted-foreground"}
                        key={item.label.value}
                    >
                        {item.label}
                        <code
                            className={`dash-figure ms-1.5 ${item.total ? "font-semibold" : "text-app-ink font-medium"}`}
                        >
                            {item.value}
                        </code>
                    </span>
                ))}
            </div>
            <div className="text-app-label flex flex-col py-2 @[40rem]:hidden" data-flow="phone:totals">
                {items.map((item) => (
                    <div
                        className="border-app-rule flex items-center justify-between border-b py-2 last:border-b-0"
                        key={item.label.value}
                    >
                        <span className={item.total ? "text-app-ink font-semibold" : "text-muted-foreground"}>
                            {item.label}
                        </span>
                        <span className={`dash-figure ${item.total ? "font-semibold" : ""}`}>{item.value}</span>
                    </div>
                ))}
            </div>
        </>
    );
}

function NoBudgets({ model }: { model: BudgetsOverview }) {
    const copy = useIntlayer("dashboard-budgets");
    const { open } = useBudgetFlows();
    const money = useMoney();
    const names = useMonthNames();
    const categoryName = useCategoryName();
    const spent = model.open.slice(0, 3);
    return (
        <div className="flex min-w-0 flex-1 flex-col gap-8 pt-8 @[44rem]:pt-14" data-flow="first">
            <section className="flex flex-col items-center gap-3 px-4 text-center">
                <h2 className="text-app-heading font-semibold">{copy.month.firstBudgetTitle}</h2>
                <p className="text-app-body">
                    {copy.month.firstBudgetLine({
                        amount: money(model.totals.total),
                        month: names.month(model.period.key),
                    })}
                </p>
                <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                    <Button onClick={() => open({ categoryId: null, kind: "new" })} type="button">
                        {copy.month.setCategory}
                    </Button>
                    <Button onClick={() => open({ kind: "overall" })} type="button" variant="outline">
                        {copy.month.setOverall}
                    </Button>
                </div>
            </section>
            {spent.length > 0 ? (
                <section className="min-w-0">
                    <h2 className="text-app-title font-[550] tracking-tight">{copy.month.mostSpent}</h2>
                    <ul className="mt-2 min-w-0">
                        {spent.map((line) => (
                            <li className="border-app-rule border-b" key={line.categoryId}>
                                <button
                                    className="hover:bg-app-hover flex w-full min-w-0 items-center gap-3 py-3 text-start select-text"
                                    onClick={(event) => {
                                        const selection = window.getSelection();
                                        // Dragging over the row to copy its text ends in a click too.
                                        if (
                                            selection?.type === "Range" &&
                                            selection.containsNode(event.currentTarget, true)
                                        ) {
                                            return;
                                        }
                                        open({ categoryId: line.categoryId, kind: "new" });
                                    }}
                                    type="button"
                                >
                                    <span className="flex min-w-0 flex-1 items-center gap-2.25">
                                        <Dot color={line.color} />
                                        <span className="text-app-body min-w-0 font-medium [overflow-wrap:anywhere]">
                                            {categoryName({ id: line.categoryId, name: line.name })}
                                        </span>
                                    </span>
                                    <span className="dash-figure text-app-body shrink-0 whitespace-nowrap">
                                        {money(line.spent)}
                                    </span>
                                    <span className="text-app-tint text-app-label shrink-0 font-medium">
                                        {copy.month.setLimit}
                                    </span>
                                </button>
                            </li>
                        ))}
                    </ul>
                </section>
            ) : null}
        </div>
    );
}

function NoData() {
    const copy = useIntlayer("dashboard-budgets");
    const { open } = useBudgetFlows();
    const { open: openEntry } = useAccountFlows();
    return (
        <div className="flex min-w-0 flex-1 flex-col items-center gap-16 pt-8 pb-16 @[44rem]:pt-16" data-flow="none">
            <section className="flex flex-col items-center gap-3 px-4 text-center">
                <h2 className="text-app-heading font-semibold">{copy.month.startWithLimit}</h2>
                <p className="text-app-body">{copy.month.startWithLimitLine}</p>
                <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                    <Button onClick={() => open({ categoryId: null, kind: "new" })} type="button">
                        {copy.month.setCategory}
                    </Button>
                    <Button onClick={() => open({ kind: "overall" })} type="button" variant="outline">
                        {copy.month.setOverall}
                    </Button>
                </div>
            </section>
            <section className="flex flex-col items-center gap-3 px-4 text-center">
                <h2 className="text-app-title font-semibold">{copy.month.noSpendingYet}</h2>
                <Button onClick={() => openEntry({ kind: "entry" })} type="button" variant="outline">
                    {copy.month.addEntry}
                </Button>
            </section>
        </div>
    );
}

function TabMeta({ model }: { model: BudgetsOverview }) {
    const copy = useIntlayer("dashboard-budgets");
    const { ledger } = useDashboard();
    if (model.phase === "closed") {
        return <>{copy.month.closedMeta({ currency: ledger.currency })}</>;
    }
    if (model.phase === "ahead") {
        return <>{copy.month.plannedMeta({ currency: ledger.currency })}</>;
    }
    return (
        <>
            {copy.month.currentMeta({
                day: daysBetween(model.period.from, ledger.today) + 1,
                days: model.period.days,
                currency: ledger.currency,
            })}
        </>
    );
}

function BudgetsTabs({
    counts,
    onTab,
    tab,
}: {
    counts: Record<BudgetTab, number>;
    onTab: (tab: BudgetTab) => void;
    tab: BudgetTab;
}) {
    const copy = useIntlayer("dashboard-budgets");
    return (
        <Tabs
            className="min-w-0 gap-0"
            onValueChange={(value) => {
                const picked = BUDGET_TABS.find((each) => each === value);
                if (picked) {
                    onTab(picked);
                }
            }}
            value={tab}
        >
            <TabsList
                aria-label={copy.title.value}
                className="gap-5 bg-transparent p-0 group-data-horizontal/tabs:h-11"
                indicatorClassName="bg-app-tint"
                variant="line"
            >
                {BUDGET_TABS.map((each) => (
                    <TabsTrigger className={TAB_TRIGGER} key={each} value={each}>
                        {copy.tabs[each]}
                        <span className={TAB_COUNT}>{counts[each]}</span>
                    </TabsTrigger>
                ))}
            </TabsList>
        </Tabs>
    );
}

function EmptyTab({ action, label }: { action: ReactNode; label: ReactNode }) {
    return (
        <div className="flex min-h-72 flex-col items-center justify-center gap-4 px-4 text-center" data-flow="empty">
            <p className="text-app-title font-semibold">{label}</p>
            {action}
        </div>
    );
}

/** The screen without its dialogs, which load on the first pointer move and have no place in a skeleton. */
export function BudgetsBody({ search, setSearch }: { search: BudgetsSearch; setSearch: SetBudgetsSearch }) {
    const copy = useIntlayer("dashboard-budgets");
    const { ledger } = useDashboard();
    const { period } = useBudgetMonth();
    const model = budgetsOverview(ledger, period);
    const hasBudgets = model.lines.length > 0 || model.overall !== null;
    const budgeted = model.overall ? [model.overall, ...model.lines] : model.lines;
    const leftOut = leftOutOf(
        budgeted.map((line) => line.standing),
        ledger.spending.rows
            .filter((row) => !row.income && row.unvalued && row.day >= period.from && row.day <= period.to)
            .map((row) => row.id)
    );
    const tab = tabOf(search);
    const overLines = model.lines.filter((line) => line.status === "over");
    if (model.overall?.status === "over") {
        overLines.unshift(model.overall);
    }
    const counts: Record<BudgetTab, number> = {
        budgets: model.lines.length,
        over: overLines.length,
        open: model.open.length,
    };
    const motion = useChanged(tab);
    const onTab = (next: BudgetTab) => setSearch({ budget: null, tab: next === "budgets" ? null : next });
    const overEmpty = (
        <EmptyTab
            action={
                <Button onClick={() => onTab("budgets")} size="sm" type="button" variant="outline">
                    {copy.month.showBudgets}
                </Button>
            }
            label={copy.month.nothingOver}
        />
    );
    const openEmpty = (
        <EmptyTab
            action={
                <Button onClick={() => onTab("budgets")} size="sm" type="button" variant="outline">
                    {copy.month.showBudgets}
                </Button>
            }
            label={copy.noOpen}
        />
    );
    let content: ReactNode = <NoData />;
    if (hasBudgets) {
        let tabBody: ReactNode;
        if (tab === "over") {
            tabBody = overLines.length === 0 ? overEmpty : <Ledger lines={overLines} model={model} showHead={false} />;
        } else if (tab === "open") {
            tabBody = model.open.length === 0 ? openEmpty : <OpenList open={model.open} />;
        } else {
            tabBody = (
                <>
                    <Ledger lines={model.lines} model={model} />
                    <WithoutLimit model={model} onOpenAll={() => onTab("open")} />
                    <FooterTotals model={model} />
                </>
            );
        }
        content = (
            <div className="flex min-w-0 flex-col" data-flow="content">
                <Hero model={model} />
                <div
                    className="border-app-rule mt-1 flex min-h-11 items-center justify-between gap-3 border-b"
                    data-flow="tabs"
                >
                    <BudgetsTabs counts={counts} onTab={onTab} tab={tab} />
                    <span className="text-muted-foreground text-app-label dash-figure hidden whitespace-nowrap @[40rem]:inline">
                        <TabMeta model={model} />
                    </span>
                </div>
                <div data-flow="body" data-motion={motion} key={tab}>
                    {tabBody}
                </div>
            </div>
        );
    } else if (model.hasData) {
        content = <NoBudgets model={model} />;
    }
    return (
        <main className="app-page-in @container min-h-(--app-page) min-w-0 px-4 pb-6 sm:px-6">
            <div className="flex min-h-(--app-page) min-w-0 flex-col" ref={reflow}>
                <div className="border-app-rule border-b">
                    <PageBar title={copy.title}>
                        <div className="flex items-center gap-1">
                            <span className="@max-[44rem]:hidden" data-flow="month">
                                <MonthStepper />
                            </span>
                            <span className="@max-[44rem]:hidden" data-flow="plan">
                                <PlanButton />
                            </span>
                            {hasBudgets ? (
                                <span data-flow="new">
                                    <NewBudgetMenu />
                                </span>
                            ) : null}
                        </div>
                    </PageBar>
                    <div className="flex items-center justify-between gap-2 pb-2 @[44rem]:hidden">
                        <MonthStepper />
                        <PlanButton />
                    </div>
                </div>
                <LeftOutNote count={leftOut} />
                <div className="flex flex-1 flex-col">{content}</div>
            </div>
        </main>
    );
}

function LegacyGate({ search, setSearch }: { search: BudgetsSearch; setSearch: SetBudgetsSearch }) {
    const { ledger } = useDashboard();
    const legacy = legacyDetailParam(ledger, search.budget);
    if (legacy !== null) {
        return (
            <>
                <DetailPage categoryId={legacy} />
                <Navigate
                    params={{ categoryId: legacy }}
                    replace
                    search={(prev) => {
                        const { budget: _budget, ...rest } = prev;
                        return rest;
                    }}
                    to="/budgets/$categoryId"
                />
            </>
        );
    }
    return <BudgetsBody search={search} setSearch={setSearch} />;
}

export function BudgetsScreen({ search, setSearch }: { search: BudgetsSearch; setSearch: SetBudgetsSearch }) {
    return (
        <BudgetFlowsProvider>
            <LegacyGate search={search} setSearch={setSearch} />
        </BudgetFlowsProvider>
    );
}
