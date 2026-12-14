import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import Alert02Icon from "@hugeicons/core-free-icons/Alert02Icon";
import ArrowUpRight01Icon from "@hugeicons/core-free-icons/ArrowUpRight01Icon";
import Calendar03Icon from "@hugeicons/core-free-icons/Calendar03Icon";
import Coins01Icon from "@hugeicons/core-free-icons/Coins01Icon";
import MoreVerticalIcon from "@hugeicons/core-free-icons/MoreVerticalIcon";
import PieChartIcon from "@hugeicons/core-free-icons/PieChartIcon";
import Tag01Icon from "@hugeicons/core-free-icons/Tag01Icon";
import Wallet01Icon from "@hugeicons/core-free-icons/Wallet01Icon";
import { Link, useNavigate } from "@tanstack/react-router";
import { Button } from "panelui-web/button";
import { Frame } from "panelui-web/frame";
import { Menu } from "panelui-web/menu";
import { Table } from "panelui-web/table";
import { Tabs } from "panelui-web/tabs";
import { Fragment, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { DataTable, MUTED } from "@/components/dashboard/accounts/accounts-ui";
import { useAccountFlows } from "@/components/dashboard/accounts/flows";
import { Glyph } from "@/components/dashboard/accounts/glyph";
import { Trend } from "@/components/dashboard/accounts/parts";
import { Empty } from "@/components/dashboard/home/empty";
import { useCategoryName, useDateFormat, useWholeMoney } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { PageBar } from "@/components/dashboard/shell/page-bar";
import { useRowsEnter } from "@/components/dashboard/use-rows-enter";
import { MenuContent } from "@/components/ui/menu-content";
import { Sidebar } from "@/components/ui/sidebar";
import { useNumberLocale } from "@/lib/exchange-locale";
import { viewTransition } from "@/lib/motion";
import { wholePercentFormat } from "@/lib/percent-format";

import { useDocked } from "../insights/use-wide";
import { BudgetFlowsProvider } from "./budget-flows";
import { cadenceOf } from "./cadence";
import { BudgetPanel, usePaceSummary } from "./dock";
import { useBudgetFlows } from "./flow-context";
import { budgetsOverview, headline, linePace, topSpenders } from "./model";
import type { BudgetLine, BudgetsOverview, OpenLine } from "./model";
import {
    BudgetMenu,
    CardHead,
    Dot,
    KEPT,
    MonthStepper,
    PaceChart,
    TRACE,
    WORTH,
    UsedBar,
    quiet,
    useBudgetMonth,
    useMoney,
    useMonthNames,
    KpiBand,
    KpiCell,
} from "./parts";
import { BUDGET_TABS, OVERALL, allRowOf, openId, openRowOf, rowFor, rowOf, tabOf } from "./search";
import type { BudgetRow, BudgetTab, BudgetsSearch, SetBudgetsSearch } from "./search";

const RECENT_ROWS = 5;

const ROW = "group relative hover:bg-app-hover aria-selected:bg-app-tint/10";

// A pseudo-element on a table row lays out as an extra cell in Chrome, so the edge lives on the first cell.
const FIRST =
    "group-aria-selected:shadow-[inset_2px_0_0_var(--color-app-tint)] rtl:group-aria-selected:shadow-[inset_-2px_0_0_var(--color-app-tint)]";

const NAME =
    "flex w-full min-w-0 items-center gap-2.25 text-start text-app-body font-medium outline-none after:absolute after:inset-0 focus-visible:underline";

const PLAIN_NAME = "flex min-w-0 items-center gap-2.25 text-app-body font-medium";

const FIGURE = "dash-figure text-app-label!";

const tabsMemo = new WeakMap<BudgetsOverview, Record<BudgetTab, readonly BudgetRow[]>>();

/** The rows each tab draws, so the table and the panel step through the same order. */
function tabRows(model: BudgetsOverview) {
    const kept = tabsMemo.get(model);
    if (kept) {
        return kept;
    }
    const rows = buildTabRows(model);
    tabsMemo.set(model, rows);
    return rows;
}

function buildTabRows(model: BudgetsOverview): Record<BudgetTab, readonly BudgetRow[]> {
    const limited = model.lines.map(rowOf);
    let head: readonly BudgetRow[] = [];
    if (model.overall) {
        head = [rowOf(model.overall)];
    } else if (model.lines.length > 0) {
        head = [allRowOf()];
    }
    const open = model.open.map(openRowOf);
    return {
        budgets: [...head, ...limited, ...open],
        open,
        over: [...(model.overall ? [rowOf(model.overall)] : []), ...limited].filter(
            (row) => row.line.status === "over"
        ),
    };
}

function NewBudgetMenu() {
    const copy = useIntlayer("dashboard-budgets");
    const { open } = useBudgetFlows();
    const { ledger } = useDashboard();
    const overall = ledger.books.mainBudget.find((row) => row.deletedAt === null);
    return (
        <Menu>
            <Menu.Trigger render={<Button />}>
                <Glyph icon={Add01Icon} size={16} />
                {copy.newBudget}
            </Menu.Trigger>
            <MenuContent align="end" className="w-60" sideOffset={4}>
                <Menu.Item onClick={() => open({ categoryId: null, kind: "new" })}>
                    <Glyph icon={Tag01Icon} size={16} />
                    {copy.menu.category}
                </Menu.Item>
                <Menu.Item
                    onClick={() => open(overall ? { budgetId: overall.localId, kind: "edit" } : { kind: "overall" })}
                >
                    <Glyph icon={PieChartIcon} size={16} />
                    {copy.menu.overall}
                </Menu.Item>
            </MenuContent>
        </Menu>
    );
}

export function PlanButton() {
    const copy = useIntlayer("dashboard-budgets");
    return (
        <Button
            nativeButton={false}
            render={<Link search={(prev) => prev} to="/budgets/plan" viewTransition={viewTransition("push-left")} />}
            variant="outline"
        >
            <Glyph icon={Calendar03Icon} className="text-muted-foreground" size={16} />
            {copy.annualPlan}
        </Button>
    );
}

function Kpis({ model }: { model: BudgetsOverview }) {
    const { ledger } = useDashboard();
    const { kpi } = useIntlayer("dashboard-budgets");
    const money = useMoney();
    const percent = wholePercentFormat(useNumberLocale());
    const { whole } = useWholeMoney(ledger.currency);
    const { lines, pace, period, phase } = model;
    const { limit, spent } = headline(model);
    const count = lines.length === 1 ? kpi.oneCategory : kpi.categories({ count: lines.length });
    const limits = (
        <KpiCell color={WORTH} icon={PieChartIcon} label={model.overall ? kpi.limit : kpi.limits} value={money(limit)}>
            {quiet(count)}
        </KpiCell>
    );
    if (phase === "ahead") {
        return (
            <KpiBand>
                {limits}
                <KpiCell secondary color={TRACE} icon={ArrowUpRight01Icon} label={kpi.spent} value={money(0)}>
                    {quiet(model.overall ? kpi.ofLimit : kpi.ofLimits)}
                </KpiCell>
                <KpiCell color={KEPT} icon={Wallet01Icon} label={kpi.left} value={money(limit)}>
                    {quiet(kpi.perDay({ amount: whole(limit / period.days) }))}
                </KpiCell>
            </KpiBand>
        );
    }
    const over = spent > limit;
    const ratio = limit > 0 ? spent / limit : 0;
    let paceBadge: ReactNode = null;
    if (pace?.even !== null && pace?.even !== undefined) {
        paceBadge =
            pace.spent <= pace.even ? (
                <span className="text-app-income text-app-caption flex items-center gap-1">
                    <Glyph icon={Coins01Icon} size={13} />
                    {kpi.underPace}
                </span>
            ) : (
                <span className="text-app-warn text-app-caption flex items-center gap-1">
                    <Glyph icon={Alert02Icon} size={13} />
                    {kpi.overPace}
                </span>
            );
    } else if (limit > 0) {
        paceBadge = quiet(kpi.held);
    }
    let daysNote: ReactNode = kpi.closed;
    if (phase === "current" && pace) {
        daysNote = pace.daysLeft === 1 ? kpi.dayLeft : kpi.daysLeft({ count: pace.daysLeft });
    }
    return (
        <KpiBand>
            {limits}
            <KpiCell secondary color={TRACE} icon={ArrowUpRight01Icon} label={kpi.spent} value={money(spent)}>
                <span className="flex min-w-0 items-center gap-2">
                    <Trend goodWhenUp={false} value={ratio > 1 ? 1 : 0}>
                        {percent(ratio)}
                    </Trend>
                    {quiet(model.overall ? kpi.ofLimit : kpi.ofLimits)}
                </span>
            </KpiCell>
            <KpiCell
                color={KEPT}
                icon={Coins01Icon}
                label={kpi.left}
                tone={over ? "text-app-spend" : ""}
                value={money(limit - spent)}
            >
                {over ? quiet(daysNote) : paceBadge}
            </KpiCell>
        </KpiBand>
    );
}

/** The muted second line of a row: how often the limit renews, or where the month is heading. */
function LineNote({ line }: { line: BudgetLine }) {
    const copy = useIntlayer("dashboard-budgets");
    const { ledger } = useDashboard();
    const money = useMoney();
    const date = useDateFormat();
    if (line.pace.runOut !== null) {
        return <span className="text-app-warn">{copy.budgetLine.runsOut({ date: date.day(line.pace.runOut) })}</span>;
    }
    if (line.status === "notStarted") {
        return <>{copy.budgetLine.starts({ date: date.day(line.standing.from) })}</>;
    }
    return (
        <>
            {copy.budgetLine.cadence[cadenceOf(line.budget.type)]}
            {line.budget.rollover && line.carry !== 0 ? (
                <>
                    {", "}
                    {copy.budgetLine.carry({ amount: money(line.carry, ledger.currency, "always") })}
                </>
            ) : null}
        </>
    );
}

function RowName({
    color,
    id,
    name,
    note,
    onOpen,
    selected,
}: {
    color: string;
    id: string;
    name: string;
    note?: ReactNode;
    onOpen: () => void;
    selected: boolean;
}) {
    return (
        <button
            aria-current={selected ? "true" : undefined}
            className={NAME}
            data-recurring-opener={id}
            onClick={onOpen}
            type="button"
        >
            <Dot color={color} />
            <span className="min-w-0 [overflow-wrap:anywhere] whitespace-normal">
                <b className="block font-medium">{name}</b>
                {note === undefined ? null : (
                    <small className="text-muted-foreground text-app-caption block">{note}</small>
                )}
            </span>
        </button>
    );
}

function UsageCell({ line }: { line: BudgetLine }) {
    const percent = wholePercentFormat(useNumberLocale());
    const { standing } = line;
    const ratio = standing.effectiveLimit > 0 ? standing.spent / standing.effectiveLimit : 0;
    return (
        <span className="flex min-w-0 items-center gap-2.5">
            <UsedBar
                color={line.color}
                even={line.pace.even}
                limit={standing.effectiveLimit}
                projected={line.pace.projected}
                spent={standing.spent}
            />
            <span className="dash-figure text-muted-foreground text-app-micro w-8 shrink-0 text-end">
                {percent(ratio)}
            </span>
        </span>
    );
}

function LineRow({ line, onOpen, selected }: { line: BudgetLine; onOpen: () => void; selected: boolean }) {
    const copy = useIntlayer("dashboard-budgets");
    const money = useMoney();
    const categoryName = useCategoryName();
    const { standing } = line;
    const name =
        line.customName ??
        (line.categoryId === null
            ? copy.allSpending.value
            : categoryName({ id: line.categoryId, name: line.categoryName }));
    return (
        <Table.Row aria-selected={selected} className={ROW}>
            <Table.Cell className={FIRST}>
                <RowName
                    color={line.color}
                    id={line.categoryId === null ? OVERALL : line.id}
                    name={name}
                    note={<LineNote line={line} />}
                    onOpen={onOpen}
                    selected={selected}
                />
            </Table.Cell>
            <Table.Cell className="w-52">
                <UsageCell line={line} />
            </Table.Cell>
            <Table.Cell align="end" className={`${FIGURE} text-muted-foreground`}>
                {money(standing.effectiveLimit)}
            </Table.Cell>
            <Table.Cell align="end" className={FIGURE}>
                {money(standing.spent)}
            </Table.Cell>
            <Table.Cell align="end" className={`${FIGURE} ${standing.remaining < 0 ? "text-app-spend" : ""}`}>
                {money(standing.remaining)}
            </Table.Cell>
            <Table.Cell className="relative z-10 w-10 text-end">
                <BudgetMenu line={line} />
            </Table.Cell>
        </Table.Row>
    );
}

/** Every limit read together while no overall one exists, so the table still has a pace to open. */
function AllRow({ model, onOpen, selected }: { model: BudgetsOverview; onOpen: () => void; selected: boolean }) {
    const copy = useIntlayer("dashboard-budgets");
    const money = useMoney();
    const percent = wholePercentFormat(useNumberLocale());
    const { ledger } = useDashboard();
    const { limit, spent } = headline(model);
    // Through today, like every category row, rather than the KPI pace that stops at the start of today.
    const { even } = linePace(
        { effectiveLimit: limit, from: model.period.from, spent, to: model.period.to },
        ledger.today
    );
    const ratio = limit > 0 ? spent / limit : 0;
    return (
        <Table.Row aria-selected={selected} className={ROW}>
            <Table.Cell className={FIRST}>
                <RowName color={MUTED} id={OVERALL} name={copy.allBudgets.value} onOpen={onOpen} selected={selected} />
            </Table.Cell>
            <Table.Cell className="w-52">
                <span className="flex min-w-0 items-center gap-2.5">
                    <UsedBar color={MUTED} even={even} limit={limit} spent={spent} />
                    <span className="dash-figure text-muted-foreground text-app-micro w-8 shrink-0 text-end">
                        {percent(ratio)}
                    </span>
                </span>
            </Table.Cell>
            <Table.Cell align="end" className={`${FIGURE} text-muted-foreground`}>
                {money(limit)}
            </Table.Cell>
            <Table.Cell align="end" className={FIGURE}>
                {money(spent)}
            </Table.Cell>
            <Table.Cell align="end" className={`${FIGURE} ${limit - spent < 0 ? "text-app-spend" : ""}`}>
                {money(limit - spent)}
            </Table.Cell>
            <Table.Cell />
        </Table.Row>
    );
}

function AddLimit({ categoryId }: { categoryId: string }) {
    const copy = useIntlayer("dashboard-budgets");
    const { open } = useBudgetFlows();
    return (
        <Button
            className="text-app-tint h-auto gap-1 p-0"
            onClick={() => open({ categoryId, kind: "new" })}
            size="sm"
            type="button"
            variant="link"
        >
            <Glyph icon={Add01Icon} size={14} />
            <span className="text-app-label">{copy.addLimit}</span>
        </Button>
    );
}

function OpenMenu({ line }: { line: OpenLine }) {
    const copy = useIntlayer("dashboard-budgets");
    const { open } = useBudgetFlows();
    const navigate = useNavigate();
    return (
        <Menu>
            <Menu.Trigger
                aria-label={copy.menu.more({ name: line.name }).value}
                render={<Button className="text-muted-foreground -mx-1 size-6" size="icon-sm" variant="ghost" />}
            >
                <Glyph icon={MoreVerticalIcon} size={17} />
            </Menu.Trigger>
            <MenuContent align="end" alignOffset={-4} className="w-60" sideOffset={4}>
                <Menu.Item
                    onClick={() =>
                        navigate({
                            params: { categoryId: line.categoryId },
                            search: (prev) => prev,
                            to: "/budgets/$categoryId",
                            viewTransition: viewTransition("push-left"),
                        })
                    }
                >
                    <Glyph icon={ArrowUpRight01Icon} size={16} />
                    {copy.menu.open}
                </Menu.Item>
                <Menu.Item onClick={() => open({ categoryId: line.categoryId, kind: "new" })}>
                    <Glyph icon={Add01Icon} size={16} />
                    {copy.addLimit}
                </Menu.Item>
            </MenuContent>
        </Menu>
    );
}

function OpenRow({
    line,
    model,
    onOpen,
    selected,
}: {
    line: OpenLine;
    model: BudgetsOverview;
    onOpen: () => void;
    selected: boolean;
}) {
    const copy = useIntlayer("dashboard-budgets");
    const money = useMoney();
    const percent = wholePercentFormat(useNumberLocale());
    const categoryName = useCategoryName();
    return (
        <Table.Row aria-selected={selected} className={ROW}>
            <Table.Cell className={FIRST}>
                <RowName
                    color={line.color}
                    id={openId(line.categoryId)}
                    name={categoryName({ id: line.categoryId, name: line.name })}
                    onOpen={onOpen}
                    selected={selected}
                />
            </Table.Cell>
            <Table.Cell className="w-52">
                <span className="flex min-w-0 items-center gap-2.5">
                    <UsedBar color={line.color} limit={1} spent={line.share} />
                    <span className="dash-figure text-muted-foreground text-app-micro w-8 shrink-0 text-end">
                        {percent(line.share)}
                    </span>
                </span>
            </Table.Cell>
            <Table.Cell>
                {model.phase === "closed" ? (
                    <span className="text-muted-foreground text-app-label">{copy.status.noLimit}</span>
                ) : (
                    <AddLimit categoryId={line.categoryId} />
                )}
            </Table.Cell>
            <Table.Cell align="end" className={FIGURE}>
                {money(line.spent)}
            </Table.Cell>
            <Table.Cell align="end" className={`${FIGURE} text-muted-foreground`}>
                {copy.none}
            </Table.Cell>
            <Table.Cell className="relative z-10 w-10 text-end">
                <OpenMenu line={line} />
            </Table.Cell>
        </Table.Row>
    );
}

function GroupRow({ columns, count, total }: { columns: number; count: number; total: string }) {
    const { footer } = useIntlayer("dashboard-budgets");
    return (
        <Table.Row className="bg-app-fill hover:bg-app-fill">
            <Table.Cell colSpan={3} className="text-app-label font-medium">
                {footer.noLimit}
                <span className="dash-figure text-muted-foreground ms-2 font-normal">{count}</span>
            </Table.Cell>
            <Table.Cell align="end" className={FIGURE}>
                {total}
            </Table.Cell>
            <Table.Cell colSpan={columns - 4} />
        </Table.Row>
    );
}

function Footnote({ label, value }: { label: ReactNode; value: string }) {
    return (
        <span className="text-muted-foreground text-app-label me-2 whitespace-nowrap">
            {label}
            <span className="dash-figure text-foreground ms-1.5 font-medium">{value}</span>
        </span>
    );
}

function BudgetTabs({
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
            className="min-w-0 flex-1"
            onValueChange={(value: string) => {
                const picked = BUDGET_TABS.find((each) => each === value);
                if (picked) {
                    onTab(picked);
                }
            }}
            value={tab}
            variant="underline"
        >
            <Tabs.List
                aria-label={copy.title.value}
                className="w-full max-w-full flex-nowrap overflow-x-auto border-b-0 @max-sm:gap-1"
            >
                {BUDGET_TABS.map((each) => (
                    <Tabs.Trigger key={each} value={each} className="@max-sm:text-app-caption @max-sm:px-1">
                        {copy.tabs[each]}
                        <Tabs.Badge className="dash-figure @max-xs:hidden">{counts[each]}</Tabs.Badge>
                    </Tabs.Trigger>
                ))}
            </Tabs.List>
        </Tabs>
    );
}

/** The phone rows: the name wraps in full, and spent pairs with left at the end of the line. */
function CompactRow({
    row,
    model,
    onOpen,
    picked,
}: {
    row: BudgetRow;
    model: BudgetsOverview;
    onOpen: () => void;
    picked: boolean;
}) {
    const open = row.kind === "open" ? row.line : null;
    const line = row.kind === "limit" ? row.line : null;
    const copy = useIntlayer("dashboard-budgets");
    const money = useMoney();
    const percent = wholePercentFormat(useNumberLocale());
    const categoryName = useCategoryName();
    let name: string;
    let subtitle: ReactNode;
    let spent: number;
    let left: number;
    let color: string;
    let barLimit: number;
    let barSpent: number;
    if (open) {
        const { categoryId, color: openColor, name: openName, share, spent: openSpent } = open;
        name = categoryName({ id: categoryId, name: openName });
        spent = openSpent;
        left = 0;
        color = openColor;
        barLimit = 1;
        barSpent = share;
        subtitle = null;
    } else if (line) {
        const { categoryId, categoryName: lineName, color: lineColor, customName, standing } = line;
        name =
            customName ??
            (categoryId === null ? copy.allSpending.value : categoryName({ id: categoryId, name: lineName }));
        ({ spent, remaining: left } = standing);
        color = lineColor;
        barLimit = standing.effectiveLimit;
        barSpent = spent;
        subtitle = <LineNote line={line} />;
    } else {
        const { limit, spent: totalSpent } = headline(model);
        spent = totalSpent;
        left = limit - spent;
        name = copy.allBudgets.value;
        color = MUTED;
        barLimit = limit;
        barSpent = spent;
        subtitle = quiet(copy.kpi.categories({ count: model.lines.length }));
    }
    const ratio = barLimit > 0 ? barSpent / barLimit : 0;
    let menu: ReactNode = null;
    if (open) {
        menu = <OpenMenu line={open} />;
    } else if (line) {
        menu = <BudgetMenu line={line} />;
    }
    return (
        <li
            aria-current={picked ? "true" : undefined}
            className="hover:bg-app-hover aria-current:bg-app-tint/10 relative border-t first:border-t-0"
        >
            <button
                className="block w-full min-w-0 py-3 ps-4 pe-9 text-start outline-none after:absolute after:inset-0 focus-visible:underline"
                data-recurring-opener={row.id}
                onClick={onOpen}
                type="button"
            >
                <span className="flex min-w-0 items-start gap-3">
                    <span className="min-w-0 flex-1">
                        <span className="flex min-w-0 items-start gap-2.25">
                            <Dot color={color} />
                            <span className="text-app-body min-w-0 font-medium [overflow-wrap:anywhere]">{name}</span>
                        </span>
                        <span className="text-muted-foreground text-app-caption mt-0.5 block min-w-0 [overflow-wrap:anywhere]">
                            {subtitle}
                        </span>
                    </span>
                    <span className="shrink-0 text-end whitespace-nowrap">
                        <b className="dash-figure text-app-body block font-medium">{money(spent)}</b>
                        <small
                            className={`dash-figure text-app-caption block ${left < 0 ? "text-app-spend" : "text-muted-foreground"}`}
                        >
                            {open ? copy.status.noLimit : money(left)}
                        </small>
                    </span>
                </span>
                <span className="mt-2 flex items-center gap-2">
                    <UsedBar color={color} limit={barLimit} spent={barSpent} />
                    <span className="dash-figure text-muted-foreground text-app-micro w-8 text-end">
                        {percent(ratio)}
                    </span>
                </span>
            </button>
            {menu === null ? null : <span className="absolute end-2 top-2 z-10">{menu}</span>}
        </li>
    );
}

function BudgetTable({
    counts,
    model,
    onOpen,
    onTab,
    rows,
    selected,
    tab,
}: {
    counts: Record<BudgetTab, number>;
    model: BudgetsOverview;
    onOpen: (row: BudgetRow) => void;
    onTab: (tab: BudgetTab) => void;
    rows: readonly BudgetRow[];
    selected: BudgetRow | null;
    tab: BudgetTab;
}) {
    const copy = useIntlayer("dashboard-budgets");
    const money = useMoney();
    const rowsEnter = useRowsEnter();
    const { columns } = copy;
    const { limit, spent } = headline(model);
    const head = [columns.category, columns.usage, columns.limit, columns.spent, columns.left, ""];
    const openAt = rows.findIndex((row) => row.kind === "open");
    const openCount = rows.filter((row) => row.kind === "open").length;
    const view = (row: BudgetRow) => {
        const onRow = () => onOpen(row);
        const picked = selected?.id === row.id;
        if (row.kind === "all") {
            return <AllRow model={model} onOpen={onRow} selected={picked} />;
        }
        if (row.kind === "open") {
            return <OpenRow line={row.line} model={model} onOpen={onRow} selected={picked} />;
        }
        return <LineRow line={row.line} onOpen={onRow} selected={picked} />;
    };
    return (
        <Frame className="flex min-w-0 flex-col">
            <Frame.Panel className="flex-1 p-0">
                <div className="flex min-w-0 items-end gap-2 px-3">
                    <BudgetTabs counts={counts} onTab={onTab} tab={tab} />
                </div>
                <div className="@container min-w-0 border-t" data-budgets-list tabIndex={-1} {...rowsEnter}>
                    {rows.length === 0 ? (
                        <div className="text-app-label flex flex-wrap items-center justify-center gap-2 px-4 py-6">
                            {tab === "over" ? copy.noOver : copy.noOpen}
                            <Button size="sm" variant="outline" onClick={() => onTab("budgets")}>
                                {copy.back}
                            </Button>
                        </div>
                    ) : (
                        <>
                            <ul className="@[46rem]:hidden">
                                {rows.map((row, index) => (
                                    <Fragment key={row.id}>
                                        {tab === "budgets" && index === openAt ? (
                                            <li className="bg-app-fill text-app-label flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                                                {copy.footer.noLimit}
                                                <span className="dash-figure text-app-micro">
                                                    {openCount} · {money(model.totals.open)}
                                                </span>
                                            </li>
                                        ) : null}
                                        <CompactRow
                                            row={row}
                                            model={model}
                                            onOpen={() => onOpen(row)}
                                            picked={row.id === selected?.id}
                                        />
                                    </Fragment>
                                ))}
                            </ul>
                            <div className="hidden @[46rem]:block">
                                <DataTable density="comfortable" head={head} numbers={3}>
                                    {rows.map((row, index) => (
                                        <Fragment key={row.id}>
                                            {tab === "budgets" && index === openAt ? (
                                                <GroupRow
                                                    columns={head.length}
                                                    count={openCount}
                                                    total={money(model.totals.open)}
                                                />
                                            ) : null}
                                            {view(row)}
                                        </Fragment>
                                    ))}
                                </DataTable>
                            </div>
                        </>
                    )}
                </div>
            </Frame.Panel>
            <Frame.Footer className="flex flex-wrap items-center gap-2">
                <span className="text-muted-foreground text-app-label">{copy.footer.withLimit}</span>
                <span className="dash-figure text-app-label font-medium">
                    {copy.kpi.categories({ count: model.lines.length })}
                </span>
                <span className="dash-figure text-app-label">
                    {copy.footer.of({ limit: money(limit), spent: money(spent) })}
                </span>
                <span className="ms-auto flex flex-wrap items-center">
                    <Footnote label={copy.side.available} value={money(limit - spent)} />
                    {model.open.length > 0 ? (
                        <Footnote label={copy.footer.noLimit} value={money(model.totals.open)} />
                    ) : null}
                    <Footnote label={copy.footer.total} value={money(model.totals.total)} />
                </span>
            </Frame.Footer>
        </Frame>
    );
}

function AheadCard({ model }: { model: BudgetsOverview }) {
    const { ahead } = useIntlayer("dashboard-budgets");
    const names = useMonthNames();
    return (
        <Frame className="mt-4 mb-4 min-w-0 flex-1">
            <Frame.Panel className="flex flex-1 flex-col divide-y-0">
                <Empty body={ahead.line} kind="panel" title={ahead.title({ month: names.month(model.period.key) })} />
            </Frame.Panel>
        </Frame>
    );
}

function NoBudgets({ model }: { model: BudgetsOverview }) {
    const copy = useIntlayer("dashboard-budgets");
    const { open } = useBudgetFlows();
    const money = useMoney();
    const percent = wholePercentFormat(useNumberLocale());
    const names = useMonthNames();
    const categoryName = useCategoryName();
    const top = topSpenders(model).map((each) => categoryName(each));
    const month = names.month(model.period.key);
    const [first = "", second = "", third = ""] = top;
    let line: ReactNode = copy.noBudgets.quiet;
    if (top.length >= 3) {
        line = copy.noBudgets.three({ first, month, second, third });
    } else if (top.length === 2) {
        line = copy.noBudgets.two({ first, month, second });
    } else if (top.length === 1) {
        line = copy.noBudgets.one({ first, month });
    }
    return (
        <>
            <Frame className="mb-4 min-w-0">
                <Frame.Panel className="flex flex-col divide-y-0">
                    <Empty
                        action={
                            <Button onClick={() => open({ categoryId: null, kind: "new" })}>
                                <Glyph icon={Add01Icon} size={16} />
                                {copy.newBudget}
                            </Button>
                        }
                        body={line}
                        kind="panel"
                        title={copy.noBudgets.title}
                    />
                </Frame.Panel>
            </Frame>
            {model.open.length > 0 ? (
                <Frame className="mb-5 min-w-0 flex-1">
                    <CardHead
                        aside={
                            <span className="dash-figure text-muted-foreground text-app-label">
                                {money(model.totals.total)}
                            </span>
                        }
                        title={copy.noBudgets.card}
                    />
                    <Frame.Panel className="max-sm:[&_tr>*]:text-app-caption! flex-1 p-0 max-sm:[&_tr>*]:px-1.5!">
                        <DataTable
                            density="comfortable"
                            head={[
                                copy.columns.category,
                                copy.columns.shareOfSpending,
                                copy.columns.spent,
                                copy.columns.share,
                                copy.columns.limit,
                            ]}
                            numbers={0}
                            phoneHidden={[2, 4]}
                        >
                            {model.open.map((each) => (
                                <Table.Row key={each.categoryId}>
                                    <Table.Cell>
                                        <Link
                                            className={`${PLAIN_NAME} hover:underline`}
                                            params={{ categoryId: each.categoryId }}
                                            search={(prev) => prev}
                                            to="/budgets/$categoryId"
                                            viewTransition={viewTransition("push-left")}
                                        >
                                            <Dot color={each.color} />
                                            <span className="min-w-0 [overflow-wrap:anywhere] whitespace-normal">
                                                {categoryName({ id: each.categoryId, name: each.name })}
                                            </span>
                                        </Link>
                                    </Table.Cell>
                                    <Table.Cell className="w-65">
                                        <UsedBar color={each.color} limit={1} spent={each.share} />
                                    </Table.Cell>
                                    <Table.Cell className={FIGURE}>{money(each.spent)}</Table.Cell>
                                    <Table.Cell className={`${FIGURE} text-muted-foreground`}>
                                        {percent(each.share)}
                                    </Table.Cell>
                                    <Table.Cell className="text-end">
                                        <AddLimit categoryId={each.categoryId} />
                                    </Table.Cell>
                                </Table.Row>
                            ))}
                        </DataTable>
                    </Frame.Panel>
                </Frame>
            ) : null}
        </>
    );
}

function NoData() {
    const copy = useIntlayer("dashboard-budgets").noData;
    const { open } = useAccountFlows();
    return (
        <Frame className="mb-5 min-w-0 flex-1">
            <Frame.Panel className="flex flex-1 flex-col divide-y-0">
                <Empty
                    action={
                        <Button onClick={() => open({ kind: "entry" })}>
                            <Glyph icon={Add01Icon} size={16} />
                            {copy.add}
                        </Button>
                    }
                    body={copy.line}
                    kind="panel"
                    title={copy.title}
                />
            </Frame.Panel>
        </Frame>
    );
}

function RailRow({ label, children }: { label: ReactNode; children: ReactNode }) {
    return (
        <div className="text-app-label flex min-h-9.5 items-center gap-3 border-b last:border-0">
            <span className="text-muted-foreground min-w-0">{label}</span>
            <span className="text-app-label ms-auto flex min-w-0 items-center gap-2 text-end">{children}</span>
        </div>
    );
}

function PaceCard({ model }: { model: BudgetsOverview }) {
    const { ledger } = useDashboard();
    const copy = useIntlayer("dashboard-budgets");
    const { whole } = useWholeMoney(ledger.currency);
    const summary = usePaceSummary();
    const { pace } = model;
    if (pace === null) {
        return null;
    }
    const elapsed = Math.max(1, pace.days.length);
    const aside = summary(model.phase, pace);
    return (
        <Frame className="min-w-0">
            <CardHead
                aside={<span className="text-muted-foreground text-app-label">{aside}</span>}
                title={copy.side.pace}
            />
            <Frame.Panel className="px-4 pt-4 pb-3">
                <PaceChart
                    currency={ledger.currency}
                    daily={pace.daily}
                    fallbackWidth={320}
                    from={model.period.from}
                    height={182}
                    label={copy.pace.chart.value}
                    limit={pace.limit}
                    total={model.period.days}
                />
                <div className="text-muted-foreground text-app-caption mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span className="flex items-center gap-1.5">
                        <span aria-hidden className="size-2 rounded-full" style={{ background: TRACE }} />
                        {copy.kpi.spent}
                    </span>
                    <span className="flex items-center gap-1.5">
                        <span aria-hidden className="border-app-ghost w-4 border-t border-dashed" />
                        {copy.pace.even}
                    </span>
                    <span className="dash-figure text-muted-foreground ms-auto">
                        {copy.kpi.perDay({ amount: whole(pace.spent / elapsed) })}
                    </span>
                </div>
            </Frame.Panel>
        </Frame>
    );
}

function Rail({ model }: { model: BudgetsOverview }) {
    const copy = useIntlayer("dashboard-budgets");
    const { ledger } = useDashboard();
    const { open } = useBudgetFlows();
    const money = useMoney();
    const date = useDateFormat();
    const categoryName = useCategoryName();
    const { pace, phase, period } = model;
    const { overall } = model;
    const forecast =
        pace && phase === "current"
            ? linePace(
                  { effectiveLimit: pace.limit, from: period.from, spent: pace.spent, to: period.to },
                  ledger.today
              )
            : null;
    const carry = overall?.carry ?? 0;
    const recent = ledger.rows
        .filter((row) => !row.income && row.day >= period.from && row.day <= period.to && row.day <= ledger.today)
        .toSorted((left, right) => right.at - left.at);
    const shown = recent.slice(0, RECENT_ROWS);
    const nameOf = (row: (typeof recent)[number]) => {
        const category = row.categoryId === null ? undefined : ledger.categories.get(row.categoryId);
        return row.note || (category ? categoryName({ id: category.id, name: category.name }) : copy.allSpending.value);
    };
    return (
        <div className="flex min-w-0 flex-col gap-4">
            <Frame className="min-w-0">
                <CardHead title={phase === "closed" ? copy.kpi.spent : copy.side.forecast} />
                <Frame.Panel className="px-4 py-3">
                    {pace === null ? (
                        <>
                            <RailRow label={copy.kpi.starts}>
                                <span className="dash-figure text-app-label">{date.day(period.from)}</span>
                            </RailRow>
                            <RailRow label={copy.columns.window.month}>
                                <span className="dash-figure text-app-label">
                                    {copy.kpi.days({ count: period.days })}
                                </span>
                            </RailRow>
                        </>
                    ) : (
                        <>
                            <p className="dash-figure text-app-figure font-semibold">
                                {money(forecast?.projected ?? pace.spent)}
                            </p>
                            <div className="mt-3">
                                <RailRow label={copy.side.dailyAverage}>
                                    <span className="dash-figure">
                                        {money(pace.spent / Math.max(1, pace.days.length))}
                                    </span>
                                </RailRow>
                                {pace.daysLeft > 0 && pace.left > 0 ? (
                                    <RailRow label={copy.side.dailyLeft}>
                                        <span className="dash-figure">{money(pace.left / pace.daysLeft)}</span>
                                    </RailRow>
                                ) : null}
                                {forecast?.runOut ? (
                                    <RailRow label={copy.pace.title}>
                                        <span className="text-app-warn">
                                            {copy.budgetLine.runsOut({ date: date.day(forecast.runOut) })}
                                        </span>
                                    </RailRow>
                                ) : null}
                            </div>
                        </>
                    )}
                    {carry === 0 ? null : (
                        <RailRow label={copy.detail.carryOver}>
                            <span className={`dash-figure ${carry < 0 ? "text-app-spend" : ""}`}>
                                {money(carry, ledger.currency, "always")}
                            </span>
                        </RailRow>
                    )}
                </Frame.Panel>
            </Frame>
            <Frame className="min-w-0">
                <CardHead
                    aside={<span className="dash-figure text-muted-foreground text-app-label">{recent.length}</span>}
                    title={copy.panel.recent}
                />
                <Frame.Panel className="p-0">
                    {shown.length === 0 ? (
                        <p className="text-muted-foreground text-app-label px-4 py-3">{copy.detail.noSpending}</p>
                    ) : (
                        <ul className="px-4">
                            {shown.map((row) => {
                                const account = row.accountId ? ledger.accounts.get(row.accountId)?.name : undefined;
                                return (
                                    <li className="flex items-center gap-2.5 border-b py-2 last:border-0" key={row.id}>
                                        <span className="min-w-0 flex-1">
                                            <b className="text-app-label block font-medium [overflow-wrap:anywhere]">
                                                {nameOf(row)}
                                            </b>
                                            <small className="text-muted-foreground text-app-caption block">
                                                {account ? `${account} · ${date.day(row.day)}` : date.day(row.day)}
                                            </small>
                                        </span>
                                        <span className="dash-figure text-app-label text-app-spend shrink-0">
                                            {money(-row.amount)}
                                        </span>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </Frame.Panel>
                {overall ? (
                    <Frame.Footer>
                        <Button
                            onClick={() => open({ budgetId: overall.id, kind: "edit" })}
                            size="sm"
                            variant="outline"
                        >
                            {copy.detail.edit}
                        </Button>
                    </Frame.Footer>
                ) : null}
            </Frame>
        </div>
    );
}

function BudgetsBody({ search, setSearch }: { search: BudgetsSearch; setSearch: SetBudgetsSearch }) {
    const copy = useIntlayer("dashboard-budgets");
    const { ledger } = useDashboard();
    const { period } = useBudgetMonth();
    const { nav } = useIntlayer("dashboard");
    const docked = useDocked();
    const [step, setStep] = useState<{ dir: "next" | "prev"; id: string } | undefined>(undefined);
    const model = budgetsOverview(ledger, period);
    const byTab = tabRows(model);
    const hasBudgets = model.lines.length > 0 || model.overall !== null;
    const tab = tabOf(search);
    const rows = byTab[tab];
    const counts = { budgets: model.lines.length, open: byTab.open.length, over: byTab.over.length };
    const selected = rowFor(rows, search.budget);
    const index = selected === null ? -1 : rows.findIndex((row) => row.id === selected.id);

    const openRow = (row: BudgetRow) => {
        setStep(undefined);
        setSearch({ budget: row.id });
    };
    const onTab = (next: BudgetTab) => {
        setStep(undefined);
        const kept = rowFor(byTab[next], search.budget) === null ? null : (search.budget ?? null);
        setSearch({ budget: kept, tab: next === "budgets" ? null : next });
    };
    const stepPanel = (by: 1 | -1) => {
        if (rows.length < 2 || index === -1) {
            return;
        }
        const next = rows[(index + by + rows.length) % rows.length];
        if (next === undefined) {
            return;
        }
        setStep({ dir: by === 1 ? "next" : "prev", id: next.id });
        setSearch({ budget: next.id }, { replace: true });
    };
    const closePanel = () => {
        const id = selected?.id ?? null;
        setStep(undefined);
        setSearch({ budget: null });
        const target =
            id === null
                ? null
                : [...document.querySelectorAll<HTMLElement>(`[data-recurring-opener="${CSS.escape(id)}"]`)].find(
                      (each) => each.offsetParent !== null
                  );
        (target ?? document.querySelector<HTMLElement>("[data-budgets-list]"))?.focus();
    };

    let body: ReactNode = <NoData />;
    if (hasBudgets) {
        body = (
            <>
                <div className="mt-3.5">
                    <Kpis model={model} />
                </div>
                {model.phase === "ahead" ? <AheadCard model={model} /> : null}
                <div className="mt-4.5 grid min-w-0 gap-4 @[54rem]:grid-cols-[minmax(0,1.86fr)_minmax(0,1fr)]">
                    <div className="flex min-w-0 flex-col gap-4">
                        <BudgetTable
                            counts={counts}
                            model={model}
                            onOpen={openRow}
                            onTab={onTab}
                            rows={rows}
                            selected={selected}
                            tab={tab}
                        />
                        <PaceCard model={model} />
                    </div>
                    <Rail model={model} />
                </div>
            </>
        );
    } else if (model.hasData) {
        body = <NoBudgets model={model} />;
    }
    const panelPosition =
        index === -1 ? null : copy.panel.position({ at: String(index + 1), total: String(rows.length) });
    return (
        <main className="flex min-h-dvh min-w-0 items-start gap-4 px-4 pb-6 sm:px-6">
            <div className="@container flex min-h-dvh min-w-0 flex-1 flex-col">
                <PageBar
                    below={
                        <span className="sm:hidden">
                            <MonthStepper />
                        </span>
                    }
                    title={
                        <span className="app-period-title flex min-w-0 items-center gap-1">
                            <Sidebar.Trigger
                                className="size-app-control-lg -ms-2 lg:hidden"
                                collapseLabel={nav.close.value}
                                expandLabel={nav.open.value}
                            />
                            {copy.title}
                        </span>
                    }
                >
                    <span className="max-sm:hidden">
                        <MonthStepper />
                    </span>
                    <PlanButton />
                    {hasBudgets ? <NewBudgetMenu /> : null}
                </PageBar>
                <div className="flex flex-1 flex-col" data-motion="dissolve" key={period.key}>
                    {body}
                </div>
            </div>
            <BudgetPanel
                docked={docked}
                model={model}
                onClose={closePanel}
                onStep={rows.length > 1 ? stepPanel : null}
                period={period}
                position={panelPosition}
                row={selected}
                step={step !== undefined && step.id === selected?.id ? step.dir : undefined}
            />
        </main>
    );
}

export function BudgetsScreen({ search, setSearch }: { search: BudgetsSearch; setSearch: SetBudgetsSearch }) {
    return (
        <BudgetFlowsProvider>
            <BudgetsBody search={search} setSearch={setSearch} />
        </BudgetFlowsProvider>
    );
}
