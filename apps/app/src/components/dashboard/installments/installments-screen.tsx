import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import ArrowUpRight01Icon from "@hugeicons/core-free-icons/ArrowUpRight01Icon";
import Clock01Icon from "@hugeicons/core-free-icons/Clock01Icon";
import Delete02Icon from "@hugeicons/core-free-icons/Delete02Icon";
import ImageAdd01Icon from "@hugeicons/core-free-icons/ImageAdd01Icon";
import Invoice01Icon from "@hugeicons/core-free-icons/Invoice01Icon";
import MoreVerticalIcon from "@hugeicons/core-free-icons/MoreVerticalIcon";
import PencilEdit02Icon from "@hugeicons/core-free-icons/PencilEdit02Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { decimalsFor } from "@outlayr/money/currency";
import { useOnChange, useOnMount } from "@outlayr/shared/lifecycle";
import { Button } from "panelui-web/button";
import { Frame } from "panelui-web/frame";
import { Menu } from "panelui-web/menu";
import { Select } from "panelui-web/select";
import { Table } from "panelui-web/table";
import { Tabs } from "panelui-web/tabs";
import { Fragment, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Cell, DataTable } from "@/components/dashboard/accounts/accounts-ui";
import { useAccountFlows } from "@/components/dashboard/accounts/flows";
import { Glyph } from "@/components/dashboard/accounts/glyph";
import { inMain } from "@/components/dashboard/accounts/model";
import { Empty } from "@/components/dashboard/home/empty";
import { useDateFormat } from "@/components/dashboard/home/format";
import { useDocked } from "@/components/dashboard/insights/use-wide";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { PageBar } from "@/components/dashboard/shell/page-bar";
import { AccountTile } from "@/components/ledger/tiles";
import { MenuContent } from "@/components/ui/menu-content";
import { SelectContent } from "@/components/ui/select-content";
import { daysBetween } from "@/lib/ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";

import { EmptyList, Stat, Stats } from "../debts/figures";
import { PanelBar, useDockedKeys } from "../recurring/dock";
import { useInstallmentFlows } from "./flow-context";
import { InstallmentDock } from "./installment-detail";
import { useDeleteInstallment } from "./installment-dialogs";
import { InstallmentFlowsProvider } from "./installment-flows";
import {
    comingRows,
    debtFree,
    installmentsSummary,
    liveOrder,
    monthTotals,
    planById,
    planViews,
    visibleRows,
} from "./model";
import type { ComingRow, InstallmentsSummary, InstallmentView, MonthTotal, PlanView } from "./model";
import { BADGE, OrderTile, OverdueBadge, PlanMenu, PlanSummary, usePlanTerms, useRowLabel } from "./parts";
import type { InstallmentsSearch, SetInstallmentsSearch } from "./search";

type Tab = "coming" | "orders" | "paidOff";

const TABS: readonly Tab[] = ["coming", "orders", "paidOff"];
const ALL = "all";
const MONTHS_SHOWN = 8;
const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/;
const NOOP: SetInstallmentsSearch = () => undefined;
const EMPTY_SEARCH: InstallmentsSearch = {};
const TABLE =
    "[&_thead_th]:h-9.25 [&_thead_th]:px-4 [&_tbody_td]:px-4 @max-[48rem]:[&_tr>*]:px-2! @max-[48rem]:[&_th]:whitespace-normal!";
const GROUP = "bg-app-fill/50 text-muted-foreground text-app-caption px-4 py-2 font-medium";

const monthIndex = (day: string) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;

// SAFETY: `--i` is a custom property the stagger keyframes read, which CSSProperties does not list.
const rowStyle = (index: number): CSSProperties => ({ "--i": Math.min(index, 12) }) as CSSProperties;

function useModel() {
    const { ledger } = useDashboard();
    const views = planViews(ledger);
    return { summary: installmentsSummary(ledger, views), views };
}

function Kpis({ summary }: { summary: InstallmentsSummary }) {
    const { ledger } = useDashboard();
    const { kpi, v2 } = useIntlayer("dashboard-installments");
    const { money: format } = useDisplayFormat();
    const date = useDateFormat();
    const { left, overdue, paid, scheduled } = summary;
    const money = (amount: number) => format(amount, ledger.currency);
    return (
        <Stats>
            <Stat
                label={kpi.leftToPay}
                note={summary.active.length === 1 ? kpi.ordersOne : kpi.orders({ count: summary.active.length })}
                value={<span className="app-rise-in">{money(left)}</span>}
            />
            <Stat
                compactHidden
                label={kpi.paidSoFar}
                note={paid === 0 ? v2.noPayments : kpi.ofTotal({ amount: money(scheduled) })}
                value={<span className="app-rise-in">{money(paid)}</span>}
            />
            <Stat
                label={kpi.overdue}
                note={overdue ? kpi.since({ date: date.day(overdue.since) }) : kpi.nothingOverdue}
                tone={(overdue?.amount ?? 0) > 0 ? "text-app-warn" : ""}
                value={<span className="app-rise-in">{money(overdue?.amount ?? 0)}</span>}
            />
        </Stats>
    );
}

function MonthNav({
    month,
    months,
    onMonth,
    today,
}: {
    month: string;
    months: readonly MonthTotal[];
    onMonth: (key: string) => void;
    today: string;
}) {
    const { v2 } = useIntlayer("dashboard-installments");
    const date = useDateFormat();
    const current = month === today.slice(0, 7);
    const previous = months.findLast((each) => each.key < month);
    const next = months.find((each) => each.key > month);
    return (
        <div className="flex shrink-0 items-center gap-1">
            <Button
                aria-label={v2.previousMonth.value}
                disabled={!previous}
                onClick={() => previous && onMonth(previous.key)}
                size="icon-sm"
                variant="ghost"
            >
                <Glyph icon={ArrowLeft01Icon} size={16} />
            </Button>
            <span className="text-app-label min-w-24 text-center font-medium">{date.monthYear(month)}</span>
            <Button
                aria-label={v2.nextMonth.value}
                disabled={!next}
                onClick={() => next && onMonth(next.key)}
                size="icon-sm"
                variant="ghost"
            >
                <Glyph icon={ArrowRight01Icon} size={16} />
            </Button>
            {current ? <span className="sr-only">{v2.currentMonth}</span> : null}
        </div>
    );
}

function MonthStrip({
    onPick,
    selected,
    today,
    totals,
}: {
    onPick: (key: string) => void;
    selected: string;
    today: string;
    totals: readonly MonthTotal[];
}) {
    const date = useDateFormat();
    const { money: format } = useDisplayFormat();
    const { ledger } = useDashboard();
    const { v2 } = useIntlayer("dashboard-installments");
    const max = Math.max(...totals.map((month) => month.total), 1);
    const spanning = new Set(totals.map((month) => month.key.slice(0, 4))).size > 1;
    const label = spanning ? date.monthYear : date.month;
    return (
        <div className="flex gap-0 overflow-x-auto">
            {totals.map((month, index) => {
                const current = month.key === today.slice(0, 7);
                const chosen = month.key === selected;
                const bar = Math.max(0, Math.min(1, month.total / max));
                const late = month.total > 0 ? Math.min(1, month.late / month.total) : 0;
                return (
                    <button
                        aria-pressed={chosen}
                        className={`app-rise-in border-border flex min-w-max flex-1 flex-col items-start gap-1.5 border-s px-2 py-3 text-left whitespace-nowrap first:border-s-0 ${
                            chosen ? "text-foreground" : "text-muted-foreground"
                        }`}
                        key={month.key}
                        onClick={() => onPick(month.key)}
                        style={{ ...rowStyle(index) }}
                        type="button"
                    >
                        <span className="text-app-caption w-full">{label(month.key)}</span>
                        <span className="dash-figure text-app-label font-medium tabular-nums">
                            {format(month.total, ledger.currency)}
                        </span>
                        {month.total > 0 ? (
                            <span className="bg-app-fill relative h-1 w-full overflow-hidden rounded-full">
                                <span
                                    className={`app-bar-scale-in absolute inset-y-0 start-0 block rounded-full ${
                                        chosen ? "bg-app-trace" : "bg-app-trace/40"
                                    }`}
                                    style={{ width: `${bar * 100}%` }}
                                >
                                    {late > 0 ? (
                                        <span
                                            className="bg-app-warn absolute inset-y-0 end-0 block rounded-full"
                                            style={{ width: `${late * 100}%` }}
                                        />
                                    ) : null}
                                </span>
                            </span>
                        ) : (
                            <span className="h-1" />
                        )}
                        {current ? <span className="sr-only">{v2.currentMonth}</span> : null}
                    </button>
                );
            })}
        </div>
    );
}

function AccountFilter({
    onPick,
    value,
    views,
}: {
    onPick: (id: string) => void;
    value: string;
    views: readonly PlanView[];
}) {
    const { tabs } = useIntlayer("dashboard-installments");
    const accounts = [...new Map(views.map((view) => [view.account.id, view.account])).values()];
    const picked = accounts.find((account) => account.id === value);
    const items = [
        { label: tabs.allAccounts.value, value: ALL },
        ...accounts.map((account) => ({ label: account.name, value: account.id })),
    ];
    return (
        <Select items={items} onValueChange={(next) => next !== null && onPick(next)} value={picked ? value : ALL}>
            <Select.Trigger aria-label={tabs.allAccounts.value} className="text-app-label! w-auto gap-2" size="sm">
                {picked ? <AccountTile account={picked.look} size="sm" /> : null}
                <Select.Value />
            </Select.Trigger>
            <SelectContent align="end">
                <Select.Item value={ALL}>{tabs.allAccounts}</Select.Item>
                <Select.Separator />
                {accounts.map((account) => (
                    <Select.Item
                        icon={<AccountTile account={account.look} size="sm" />}
                        key={account.id}
                        value={account.id}
                    >
                        {account.name}
                    </Select.Item>
                ))}
            </SelectContent>
        </Select>
    );
}

function ImportButton({ className = "" }: { className?: string }) {
    const { importScreenshot } = useIntlayer("dashboard-installments");
    const { open } = useAccountFlows();
    return (
        <Button className={className} onClick={() => open({ kind: "scan" })} size="sm" variant="outline">
            <Glyph icon={ImageAdd01Icon} className="text-muted-foreground" size={16} />
            {importScreenshot}
        </Button>
    );
}

function NewPurchase() {
    const { newPurchase } = useIntlayer("dashboard-installments");
    const { open } = useAccountFlows();
    return (
        <Button onClick={() => open({ kind: "purchase" })} size="sm">
            {newPurchase}
        </Button>
    );
}

function EmptyOrders() {
    const { columns, empty, newPurchase } = useIntlayer("dashboard-installments");
    const { open } = useAccountFlows();
    return (
        <EmptyList
            action={
                <Button onClick={() => open({ kind: "purchase" })} variant="secondary">
                    {newPurchase}
                </Button>
            }
            body={empty.line}
            columns={[
                { bar: "w-16" },
                { bar: "w-32", lead: true },
                { bar: "w-24" },
                { align: "end", bar: "w-20" },
                { align: "end", bar: "w-20" },
            ]}
            head={[columns.date, columns.order, columns.status, columns.amount, columns.leftAfter]}

            title={empty.title}
        />
    );
}

function OrderLink({ onOpen, view }: { onOpen: () => void; view: PlanView }) {
    return (
        <button
            className="text-app-label flex w-full min-w-0 items-center gap-2.5 text-start font-medium hover:underline"
            data-recurring-opener={view.id}
            onClick={onOpen}
            type="button"
        >
            <OrderTile look={view.look} />
            <span className="truncate">{view.name}</span>
        </button>
    );
}

const SOFT = "dash-figure text-muted-foreground text-app-label";

interface OrderTableProps {
    onOpen: (planId: string) => void;
    selected: string | null;
    views: readonly PlanView[];
}

function CompactOrders({ onOpen, selected, views }: OrderTableProps) {
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    return (
        <ul className="divide-y @[36rem]:hidden">
            {views.map((view) => {
                const day = view.paidOff ?? view.next?.day;
                return (
                    <li
                        className={`relative flex items-center gap-3 px-4 py-3 ${selected === view.id ? "bg-app-tint/10" : ""}`}
                        key={view.id}
                    >
                        <OrderTile look={view.look} />
                        <div className="min-w-0 flex-1">
                            <button
                                className="text-app-label block w-full truncate text-start font-medium after:absolute after:inset-0 focus-visible:underline"
                                aria-current={selected === view.id || undefined}
                                data-recurring-opener={view.id}
                                onClick={() => onOpen(view.id)}
                                type="button"
                            >
                                {view.name}
                            </button>
                            <span className="text-muted-foreground text-app-caption block truncate">
                                {view.account.name}
                            </span>
                        </div>
                        <div className="dash-figure text-app-label text-end">
                            {money(view.finished ? view.price : view.left, view.currency)}
                            {day ? (
                                <div
                                    className={`text-app-caption ${view.next?.overdue ? "text-app-warn" : "text-muted-foreground"}`}
                                >
                                    {date.day(day)}
                                </div>
                            ) : null}
                        </div>
                        <span className="relative">
                            <PlanMenu view={view} />
                        </span>
                    </li>
                );
            })}
        </ul>
    );
}

function OrdersTable({ onOpen, selected, views }: OrderTableProps) {
    const { columns, progress } = useIntlayer("dashboard-installments");
    const { money: format } = useDisplayFormat();
    const terms = usePlanTerms();
    const due = useDateFormat();
    return (
        <>
            <CompactOrders onOpen={onOpen} selected={selected} views={views} />
            <div className="hidden @[36rem]:block @max-[48rem]:[&_tr>*:nth-child(2)]:hidden">
                <DataTable
                    head={[columns.order, columns.plan, columns.progress, columns.next, columns.leftToPay]}
                    numbers={1}
                >
                    {views.map((view) => (
                        <Table.Row
                            aria-selected={selected === view.id}
                            className="aria-selected:bg-app-tint/10 h-14.75"
                            key={view.id}
                        >
                            <Cell className="w-full max-w-0 min-w-32">
                                <OrderLink onOpen={() => onOpen(view.id)} view={view} />
                            </Cell>
                            <Cell className={SOFT}>{terms(view)}</Cell>
                            <Cell className="w-36">
                                <span className="dash-figure text-muted-foreground text-app-caption">
                                    {progress({ count: view.count, paid: view.paidCount })}
                                </span>
                            </Cell>
                            <Cell>
                                {view.next?.overdue ? (
                                    <OverdueBadge />
                                ) : (
                                    <span className={SOFT}>{view.next ? due.day(view.next.day) : "–"}</span>
                                )}
                            </Cell>
                            <Cell figure>
                                <span className="flex items-center justify-end gap-3">
                                    <span className="dash-figure text-app-label font-medium tabular-nums">
                                        {format(view.left, view.currency)}
                                    </span>
                                    <PlanMenu view={view} />
                                </span>
                            </Cell>
                        </Table.Row>
                    ))}
                </DataTable>
            </div>
        </>
    );
}

function PaidOffTable({ onOpen, selected, views }: OrderTableProps) {
    const { columns } = useIntlayer("dashboard-installments");
    const { money: format } = useDisplayFormat();
    const terms = usePlanTerms();
    const date = useDateFormat();
    return (
        <>
            <CompactOrders onOpen={onOpen} selected={selected} views={views} />
            <div className="hidden @[36rem]:block @max-[48rem]:[&_tr>*:nth-child(2)]:hidden">
                <DataTable
                    head={[columns.order, columns.plan, columns.account, columns.paidOff, columns.price]}
                    numbers={1}
                >
                    {views.map((view) => (
                        <Table.Row
                            aria-selected={selected === view.id}
                            className="aria-selected:bg-app-tint/10 h-14.75"
                            key={view.id}
                        >
                            <Cell className="w-full max-w-0 min-w-32">
                                <OrderLink onOpen={() => onOpen(view.id)} view={view} />
                            </Cell>
                            <Cell className={SOFT}>{terms(view)}</Cell>
                            <Cell>
                                <span className="text-app-label flex min-w-0 items-center gap-2">
                                    <AccountTile account={view.account.look} size="sm" />
                                    <span className="max-w-32 truncate">{view.account.name}</span>
                                </span>
                            </Cell>
                            <Cell>
                                {view.paidOff ? (
                                    <span
                                        className={`${BADGE} bg-app-income/14 text-app-income inline-flex items-center`}
                                    >
                                        {date.day(view.paidOff)}
                                    </span>
                                ) : null}
                            </Cell>
                            <Cell figure>{format(view.price, view.currency)}</Cell>
                        </Table.Row>
                    ))}
                </DataTable>
            </div>
        </>
    );
}

function StatusCell({ item, view }: { item: InstallmentView; view: PlanView }) {
    const { status, v2 } = useIntlayer("dashboard-installments");
    const { today } = useDashboard().ledger;
    if (item.status === "paid") {
        return <span className="text-muted-foreground text-app-label">{status.paid}</span>;
    }
    if (item.overdue) {
        return (
            <span className="text-app-warn text-app-label font-medium">
                {v2.daysLate({ count: Math.abs(daysBetween(today, item.day)) })}
            </span>
        );
    }
    if (liveOrder(view).get(item.id)?.last) {
        return <span className="text-muted-foreground text-app-label">{v2.lastOne}</span>;
    }
    const days = daysBetween(today, item.day);
    if (days <= 7) {
        if (days === 0) {
            return <span className="text-muted-foreground text-app-label">{status.today}</span>;
        }
        if (days === 1) {
            return <span className="text-muted-foreground text-app-label">{status.tomorrow}</span>;
        }
        return <span className="text-muted-foreground text-app-label">{status.inDays({ count: days })}</span>;
    }
    return null;
}

function ComingMenu({ item, onOpen, view }: { item: InstallmentView; onOpen: () => void; view: PlanView }) {
    const { fee, menu } = useIntlayer("dashboard-installments");
    const { open } = useInstallmentFlows();
    const remove = useDeleteInstallment();
    const { money: format } = useDisplayFormat();
    // The dialog pours its amount oldest first, so a later row cannot be paid on its own.
    const next = item.id === view.next?.id;
    return (
        <Menu>
            <Menu.Trigger
                aria-label={menu.more({ name: view.name }).value}
                render={<Button className="text-muted-foreground -mx-2 size-6.5" size="icon-sm" variant="ghost" />}
            >
                <Glyph icon={MoreVerticalIcon} size={17} />
            </Menu.Trigger>
            <MenuContent align="end" alignOffset={-4} className="w-59" sideOffset={4}>
                {next ? (
                    <Menu.Item onClick={() => open({ installmentId: item.id, kind: "pay", planId: view.id })}>
                        <Glyph icon={ArrowUpRight01Icon} size={16} />
                        {menu.pay({ amount: format(item.remaining, view.currency) })}
                    </Menu.Item>
                ) : null}
                {next && view.left > item.remaining ? (
                    <Menu.Item onClick={() => open({ kind: "payAll", planId: view.id })}>
                        <Glyph icon={Tick02Icon} size={16} />
                        {menu.payAll({ amount: format(view.left, view.currency) })}
                    </Menu.Item>
                ) : null}
                {next ? (
                    <Menu.Item
                        onClick={() => open({ fee: true, installmentId: item.id, kind: "pay", planId: view.id })}
                    >
                        <Glyph icon={Clock01Icon} size={16} />
                        {fee.add}
                    </Menu.Item>
                ) : null}
                <Menu.Item onClick={onOpen}>
                    <Glyph icon={Invoice01Icon} size={16} />
                    {menu.open}
                </Menu.Item>
                <Menu.Separator />
                <Menu.Item onClick={() => open({ installmentId: item.id, kind: "edit", planId: view.id })}>
                    <Glyph icon={PencilEdit02Icon} size={16} />
                    {menu.edit}
                </Menu.Item>
                <Menu.Item onClick={() => remove(view, item)} variant="destructive">
                    <Glyph icon={Delete02Icon} size={16} />
                    {menu.deleteInstallment}
                </Menu.Item>
            </MenuContent>
        </Menu>
    );
}

function ComingRowView({
    enter,
    index,
    item,
    onOpen,
    selected,
}: {
    enter: boolean;
    index: number;
    item: ComingRow;
    onOpen: (planId: string) => void;
    selected: boolean;
}) {
    const { money: format } = useDisplayFormat();
    const date = useDateFormat();
    const rowLabel = useRowLabel();
    const { plan, row } = item;
    return (
        <Table.Row
            aria-selected={selected}
            className={`group hover:bg-app-hover relative h-14.75 ${enter ? "app-row-in" : ""} ${selected ? "app-tint-flash bg-app-tint/10" : ""}`}
            style={rowStyle(index)}
        >
            <Cell className="w-full max-w-0 min-w-28">
                <button
                    aria-current={selected ? "true" : undefined}
                    className="text-app-label flex w-full min-w-0 items-center gap-2.5 text-start font-medium outline-none after:absolute after:inset-0 focus-visible:underline"
                    data-recurring-opener={plan.id}
                    onClick={() => onOpen(plan.id)}
                    type="button"
                >
                    <OrderTile look={plan.look} />
                    <span className="min-w-0 truncate">{plan.name}</span>
                </button>
            </Cell>
            <Cell>
                <span className="text-muted-foreground text-app-label flex min-w-0 items-center gap-2">
                    <AccountTile account={plan.account.look} size="xs" />
                    <span className="max-w-24 truncate">{plan.account.name}</span>
                </span>
            </Cell>
            <Cell>
                <span className="text-muted-foreground text-app-label min-w-0 truncate">{rowLabel(plan, row)}</span>
            </Cell>
            <Cell>
                <span className="flex min-w-0 flex-col leading-5">
                    <span className={`dash-figure text-app-label ${row.overdue ? "text-app-warn font-medium" : ""}`}>
                        {date.day(row.day)}
                    </span>
                    <span className={`text-app-caption ${row.overdue ? "text-app-warn" : "text-muted-foreground"}`}>
                        <StatusCell item={row} view={plan} />
                    </span>
                </span>
            </Cell>
            <Cell figure>
                <span className="dash-figure text-app-label font-medium tabular-nums">
                    {format(row.remaining, plan.currency)}
                </span>
            </Cell>
            <Cell>
                <span
                    className={`relative z-10 flex justify-end group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100 ${selected ? "opacity-100" : "opacity-0"}`}
                >
                    <ComingMenu item={row} onOpen={() => onOpen(plan.id)} view={plan} />
                </span>
            </Cell>
        </Table.Row>
    );
}

function CompactComingRow({ item, onOpen }: { item: ComingRow; onOpen: (planId: string) => void }) {
    const { money: format } = useDisplayFormat();
    const date = useDateFormat();
    const rowLabel = useRowLabel();
    const { plan, row } = item;
    return (
        <div className="relative flex min-h-14 items-center gap-3 border-b px-4 py-2.5 last:border-b-0">
            <OrderTile look={plan.look} />
            <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-3">
                    <button
                        className="text-app-label min-w-0 truncate text-start font-medium outline-none after:absolute after:inset-0 focus-visible:underline"
                        data-recurring-opener={plan.id}
                        onClick={() => onOpen(plan.id)}
                        type="button"
                    >
                        {plan.name}
                    </button>
                    <span className="dash-figure text-app-label ms-auto shrink-0 font-medium tabular-nums">
                        {format(row.remaining, plan.currency)}
                    </span>
                </div>
                <div className="text-muted-foreground text-app-caption mt-0.5 flex min-w-0 items-center gap-2 leading-5">
                    <span className="min-w-0 wrap-anywhere">
                        {plan.account.name} · {rowLabel(plan, row)}
                    </span>
                    <span className={`dash-figure ms-auto shrink-0 ${row.overdue ? "text-app-warn" : ""}`}>
                        {date.day(row.day)}
                    </span>
                </div>
            </div>
            <span className="relative z-10 shrink-0">
                <ComingMenu item={row} onOpen={() => onOpen(plan.id)} view={plan} />
            </span>
        </div>
    );
}

function GroupRow({ label, total }: { label: ReactNode; total: string }) {
    const cells = "text-muted-foreground text-app-caption h-8 min-w-0 truncate py-0 font-medium";
    const figure = "dash-figure text-muted-foreground text-app-caption h-8 py-0 text-end font-medium whitespace-nowrap";
    return (
        <Table.Row className="bg-app-bg hover:bg-app-bg">
            <Table.Cell className={cells} colSpan={4}>
                {label}
            </Table.Cell>
            <Table.Cell className={figure}>{total}</Table.Cell>
            <Table.Cell className="h-8" />
        </Table.Row>
    );
}

function ComingTable({
    enter,
    enterIds,
    month,
    onOpen,
    rows,
    selected,
    today,
}: {
    enter: boolean;
    enterIds: ReadonlySet<string>;
    month: string;
    onOpen: (planId: string) => void;
    rows: readonly ComingRow[];
    selected: string | null;
    today: string;
}) {
    const { money: format } = useDisplayFormat();
    const { ledger } = useDashboard();
    const total = (list: readonly ComingRow[]) =>
        format(
            list.reduce((sum, { plan, row }) => sum + inMain(ledger, row.remaining, plan.currency).value, 0),
            ledger.currency
        );
    const shown = useComingGroups(rows, month, today);
    const offsets = shown.map((_, group) => shown.slice(0, group).reduce((count, each) => count + each.rows.length, 0));
    return (
        <>
            {shown.map((group, index) => (
                <Fragment key={group.key}>
                    <GroupRow label={`${group.label} · ${group.rows.length}`} total={total(group.rows)} />
                    {group.rows.map((item, row) => (
                        <ComingRowView
                            enter={enter && enterIds.has(item.row.id)}
                            index={(offsets[index] ?? 0) + row}
                            item={item}
                            key={item.row.id}
                            onOpen={onOpen}
                            selected={selected === item.plan.id}
                        />
                    ))}
                </Fragment>
            ))}
        </>
    );
}

function useComingGroups(rows: readonly ComingRow[], month: string, today: string) {
    const { v2 } = useIntlayer("dashboard-installments");
    const date = useDateFormat();
    const current = month === today.slice(0, 7);
    // A late row belongs to no month: it stays at the top whatever the strip selects.
    const late = rows.filter(({ row }) => row.day < today);
    const monthRows = rows.filter(({ row }) => row.day >= today && row.day.slice(0, 7) === month);
    const week = current ? monthRows.filter(({ row }) => daysBetween(today, row.day) <= 7) : [];
    const rest = current ? monthRows.filter(({ row }) => daysBetween(today, row.day) > 7) : monthRows;
    const groups: readonly { key: string; label: ReactNode; rows: readonly ComingRow[] }[] = current
        ? [
              { key: "late", label: v2.late, rows: late },
              { key: "week", label: v2.thisWeek, rows: week },
              { key: `later:${month}`, label: v2.laterIn({ month: date.month(month) }), rows: rest },
          ]
        : [
              { key: "late", label: v2.late, rows: late },
              { key: month, label: date.month(month), rows: rest },
          ];
    return groups.filter((group) => group.rows.length > 0);
}

function CompactComingTable({
    month,
    onOpen,
    rows,
    today,
}: {
    month: string;
    onOpen: (planId: string) => void;
    rows: readonly ComingRow[];
    today: string;
}) {
    const groups = useComingGroups(rows, month, today);
    return (
        <div>
            {groups.map((group) => (
                <section key={group.key}>
                    <div className={GROUP}>
                        {group.label} · {group.rows.length}
                    </div>
                    {group.rows.map((item) => (
                        <CompactComingRow item={item} key={item.row.id} onOpen={onOpen} />
                    ))}
                </section>
            ))}
        </div>
    );
}

function Section({
    accountId,
    dock,
    enter,
    enterIds,
    hasPlans,
    month,
    months,
    onAccount,
    onMonth,
    onOpen,
    onTab,
    rows,
    summary,
    tab,
    tabCounts,
    today,
}: {
    accountId: string;
    dock: string | null;
    enter: boolean;
    enterIds: ReadonlySet<string>;
    hasPlans: boolean;
    month: string;
    months: readonly MonthTotal[];
    onAccount: (id: string) => void;
    onMonth: (key: string) => void;
    onOpen: (planId: string) => void;
    onTab: (tab: Tab) => void;
    rows: readonly ComingRow[];
    summary: InstallmentsSummary;
    tab: Tab;
    tabCounts: Record<Tab, number>;
    today: string;
}) {
    const { columns, comingUp, empty, kpi, tabs, v2 } = useIntlayer("dashboard-installments");
    const { money: format } = useDisplayFormat();
    const date = useDateFormat();
    const { ledger } = useDashboard();
    const labels: Record<Tab, ReactNode> = {
        coming: comingUp,
        orders: tabs.orders,
        paidOff: tabs.paidOff,
    };
    const shorts: Record<Tab, ReactNode> = {
        coming: tabs.comingShort,
        orders: tabs.ordersShort,
        paidOff: tabs.paidOffShort,
    };
    const mine = (view: PlanView) => accountId === ALL || view.account.id === accountId;
    const active = summary.active.filter(mine);
    const shownOff = summary.paidOff.filter(mine);
    const priced = shownOff.reduce((sum, view) => sum + inMain(ledger, view.price, view.currency).value, 0);
    const period = rows.reduce((sum, { plan, row }) => sum + inMain(ledger, row.remaining, plan.currency).value, 0);
    const clearAction =
        accountId === ALL ? undefined : (
            <Button onClick={() => onAccount(ALL)} variant="secondary">
                {empty.clearFilters}
            </Button>
        );
    const body = () => {
        if (tab === "coming") {
            if (rows.length === 0) {
                const current = month === today.slice(0, 7);
                const nextMonth = months.find((each) => each.key !== month && each.total > 0);
                let action = clearAction;
                if (!current) {
                    action = (
                        <Button onClick={() => onMonth(today.slice(0, 7))} variant="secondary">
                            {v2.currentMonth}
                        </Button>
                    );
                } else if (accountId === ALL && nextMonth) {
                    action = (
                        <Button onClick={() => onMonth(nextMonth.key)} variant="secondary">
                            {date.month(nextMonth.key)}
                        </Button>
                    );
                }
                return (
                    <EmptyList
                        action={action}
                        body={empty.comingLine}
                        columns={[
                            { bar: "w-32", lead: true },
                            { bar: "w-24" },
                            { bar: "w-20" },
                            { bar: "w-16" },
                            { align: "end", bar: "w-20" },
                        ]}
                        head={[columns.order, columns.account, columns.installment, columns.due, columns.amount]}

                        title={current ? v2.nothingDue : empty.comingTitle({ month: date.month(month) })}
                    />
                );
            }
            return (
                <>
                    <div className="hidden @[36rem]:block">
                        <DataTable
                            head={[
                                columns.order,
                                columns.account,
                                columns.installment,
                                columns.due,
                                columns.amount,
                                "",
                            ]}
                            numbers={1}
                        >
                            <ComingTable
                                enter={enter}
                                enterIds={enterIds}
                                month={month}
                                onOpen={onOpen}
                                rows={rows}
                                selected={dock}
                                today={today}
                            />
                        </DataTable>
                    </div>
                    <div className="@[36rem]:hidden">
                        <CompactComingTable month={month} onOpen={onOpen} rows={rows} today={today} />
                    </div>
                </>
            );
        }
        if (tab === "orders") {
            if (active.length === 0) {
                return (
                    <EmptyList
                        action={clearAction}
                        body={empty.ordersLine}
                        columns={[
                            { bar: "w-32", lead: true },
                            { bar: "w-24" },
                            { bar: "w-20" },
                            { align: "end", bar: "w-20" },
                            { align: "end", bar: "w-20" },
                        ]}
                        head={[columns.order, columns.plan, columns.progress, columns.next, columns.leftToPay]}

                        title={empty.ordersTitle}
                    />
                );
            }
            return <OrdersTable onOpen={onOpen} selected={dock} views={active} />;
        }
        if (shownOff.length === 0) {
            return (
                <EmptyList
                    action={
                        accountId === ALL ? undefined : (
                            <Button onClick={() => onAccount(ALL)} variant="secondary">
                                {empty.clearFilters}
                            </Button>
                        )
                    }
                    body={empty.paidOffLine}
                    columns={[
                        { bar: "w-24", lead: true },
                        { bar: "w-28" },
                        { bar: "w-24" },
                        { bar: "w-20" },
                        { align: "end", bar: "w-20" },
                    ]}
                    head={[columns.order, columns.plan, columns.account, columns.paidOff, columns.price]}

                    title={empty.paidOffTitle}
                />
            );
        }
        return (
            <>
                <PaidOffTable onOpen={onOpen} selected={dock} views={shownOff} />
                <div className="text-app-label flex h-12 items-center justify-between px-4">
                    <span className="text-muted-foreground dash-figure">{shownOff.length}</span>
                    <span className="dash-figure tabular-nums">{format(priced, ledger.currency)}</span>
                </div>
            </>
        );
    };
    return (
        <Frame className="app-rise-in min-w-0 flex-1" variant="plain">
            <Frame.Panel className={`rounded-app-xl ${TABLE}`}>
                <div className="border-border flex min-h-14 flex-wrap items-center gap-2 border-b px-4 py-2">
                    <Tabs
                        className="min-w-0 max-sm:w-full sm:flex-1"
                        onValueChange={onTab}
                        value={tab}
                        variant="segmented"
                    >
                        <Tabs.List aria-label={comingUp.value} className="max-w-full overflow-x-auto">
                            {TABS.map((each) => (
                                <Tabs.Trigger key={each} value={each}>
                                    <span className="@max-[42rem]:hidden">{labels[each]}</span>
                                    <span className="hidden @max-[42rem]:inline">{shorts[each]}</span>
                                    <span className="dash-figure text-muted-foreground text-app-caption tabular-nums">
                                        {tabCounts[each]}
                                    </span>
                                </Tabs.Trigger>
                            ))}
                        </Tabs.List>
                    </Tabs>
                    <div className="ms-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
                        {tab === "coming" ? (
                            <MonthNav month={month} months={months} onMonth={onMonth} today={today} />
                        ) : null}
                        {hasPlans ? (
                            <AccountFilter
                                onPick={onAccount}
                                value={accountId}
                                views={[...summary.active, ...summary.paidOff]}
                            />
                        ) : null}
                    </div>
                </div>
                <div data-motion="dissolve" key={`${tab}-${month}-${accountId}`}>
                    {body()}
                </div>
                {tab === "coming" ? (
                    <div className="border-border border-t">
                        {rows.length > 0 ? (
                            <div className="flex items-center justify-between gap-3 px-4 py-3">
                                <span className="text-muted-foreground text-app-label">
                                    {v2.total}
                                    <span className="dash-figure ms-2 tabular-nums">
                                        {rows.length === 1 ? kpi.paymentsOne : kpi.payments({ count: rows.length })}
                                    </span>
                                </span>
                                <span className="dash-figure text-app-label font-medium tabular-nums">
                                    {format(period, ledger.currency)}
                                </span>
                            </div>
                        ) : null}
                        <div className="border-border border-t px-2">
                            <MonthStrip onPick={onMonth} selected={month} today={today} totals={months} />
                        </div>
                    </div>
                ) : null}
            </Frame.Panel>
        </Frame>
    );
}

function InstallmentsList({ search, setSearch }: { search: InstallmentsSearch; setSearch: SetInstallmentsSearch }) {
    const { title, v2 } = useIntlayer("dashboard-installments");
    const { ledger } = useDashboard();
    const { summary, views } = useModel();
    const date = useDateFormat();
    const [tab, setTab] = useState<Tab>(
        summary.active.length === 0 && summary.paidOff.length > 0 ? "paidOff" : "coming"
    );
    const [enter, setEnter] = useState(true);
    // Only the rows painted on first load animate in; sync can add more while the screen is open.
    const [enterIds] = useState(() => new Set(comingRows(views).map((item) => item.row.id)));
    // A plan deleted or gone from a stale link leaves its id in the URL; clear it for the next visit.
    const clearStale = (): undefined => {
        if (search.plan !== undefined && planById(views, search.plan) === null) {
            setSearch({ plan: null }, { replace: true });
        }
        return undefined;
    };
    useOnMount(clearStale);
    useOnChange([search.plan, views], clearStale);
    const accountId = search.account ?? ALL;
    const month = search.month !== undefined && MONTH_KEY.test(search.month) ? search.month : ledger.today.slice(0, 7);
    const empty = views.length === 0;
    const rows = comingRows(views);
    // A filter that points at an account with no plans left reads as All accounts everywhere, not as an empty table.
    const accountsWithPlans = new Set(views.map((view) => view.account.id));
    const account = accountId === ALL || accountsWithPlans.has(accountId) ? accountId : ALL;
    const mine = (view: PlanView) => account === ALL || view.account.id === account;
    const shownSummary = account === ALL ? summary : installmentsSummary(ledger, views.filter(mine));
    const accountRows = rows.filter(({ plan }) => mine(plan));
    // One selector feeds the table, its tab count and the strip: the selected month plus anything overdue.
    const visible = visibleRows(accountRows, month, ledger.today);
    const free = debtFree(accountRows);
    const freeMonth = free ?? ledger.today;
    const monthCount = Math.max(MONTHS_SHOWN, monthIndex(freeMonth) - monthIndex(ledger.today) + 1);
    const totals = monthTotals(
        accountRows,
        ledger.today,
        monthCount,
        ({ plan, row }) => inMain(ledger, row.remaining, plan.currency).value,
        decimalsFor(ledger.currency)
    );
    const dockPlan = search.plan === undefined ? null : planById(views, search.plan);
    const dock = dockPlan?.id ?? null;
    // The dock steps through the plans the current tab and filters show, in the order they are listed.
    const order = (() => {
        if (tab === "coming") {
            return [...new Set(visible.map(({ plan }) => plan.id))];
        }
        if (tab === "orders") {
            return summary.active.filter(mine).map((view) => view.id);
        }
        return summary.paidOff.filter(mine).map((view) => view.id);
    })();
    const at = dock === null ? -1 : order.indexOf(dock);
    const onStep =
        order.length > 1 && at !== -1
            ? (by: 1 | -1) => {
                  const id = order[(at + by + order.length) % order.length];
                  if (id) {
                      setSearch({ plan: id }, { replace: true });
                  }
              }
            : null;
    let subline: string | undefined;
    if (free) {
        subline =
            free < ledger.today
                ? v2.overdueSince({ date: date.day(shownSummary.overdue?.since ?? free) }).value
                : v2.debtFree({ date: date.day(free) }).value;
    }
    const onAccount = (id: string) => {
        setEnter(false);
        setSearch({ account: id === ALL ? null : id }, { replace: true });
    };
    const onMonth = (key: string) => {
        setEnter(false);
        setSearch({ month: key === ledger.today.slice(0, 7) ? null : key }, { replace: true });
    };
    return (
        <main className="@container min-h-dvh min-w-0 px-4 pb-5 sm:px-6 sm:pb-6">
            <div className="flex min-w-0 flex-col gap-4.5">
                <PageBar subline={subline} title={title}>
                    <span className="hidden @[42rem]:contents">
                        <ImportButton />
                    </span>
                    <NewPurchase />
                </PageBar>
                <Kpis summary={shownSummary} />
                <div className={`grid min-w-0 grid-cols-1 gap-4.5 ${empty ? "" : "xl:grid-cols-[1.9fr_1fr]"}`}>
                    <div className="@container flex min-w-0 flex-col gap-4.5">
                        {empty ? (
                            <Frame className="app-rise-in min-w-0 flex-1" variant="plain">
                                <Frame.Panel className={`rounded-app-xl ${TABLE}`}>
                                    <EmptyOrders />
                                </Frame.Panel>
                            </Frame>
                        ) : (
                            <Section
                                accountId={account}
                                dock={dock}
                                enter={enter}
                                enterIds={enterIds}
                                hasPlans={views.length > 0}
                                month={month}
                                months={totals}
                                onAccount={onAccount}
                                onMonth={onMonth}
                                onOpen={(planId) => setSearch({ plan: planId })}
                                onTab={(next) => {
                                    setEnter(false);
                                    setTab(next);
                                }}
                                rows={visible}
                                summary={summary}
                                tab={tab}
                                tabCounts={{
                                    coming: visible.length,
                                    orders: summary.active.filter(mine).length,
                                    paidOff: summary.paidOff.filter(mine).length,
                                }}
                                today={ledger.today}
                            />
                        )}
                    </div>
                    {empty ? null : (
                        <InstallmentsSidebar
                            onClose={() => setSearch({ plan: null })}
                            onStep={onStep}
                            position={at === -1 ? null : v2.position({ at: at + 1, total: order.length })}
                            view={dockPlan}
                        />
                    )}
                </div>
                <div className="@[42rem]:hidden">
                    <ImportButton className="w-full" />
                </div>
            </div>
            <InstallmentDock
                onClose={() => setSearch({ plan: null })}
                onStep={onStep}
                position={at === -1 ? null : v2.position({ at: at + 1, total: order.length })}
                view={dockPlan}
            />
        </main>
    );
}

function InstallmentsSidebar({
    onClose,
    onStep,
    position,
    view,
}: {
    onClose: () => void;
    onStep: ((by: 1 | -1) => void) | null;
    position: string | null;
    view: PlanView | null;
}) {
    const { detail } = useIntlayer("dashboard-installments");
    const surface = useRef<HTMLElement>(null);
    const docked = useDocked();
    useDockedKeys({ active: docked && view !== null, onClose, onStep, surface });
    if (!docked) {
        return null;
    }
    return (
        <aside
            className="hidden min-w-0 xl:sticky xl:top-0 xl:flex xl:max-h-dvh xl:flex-col xl:self-start xl:overflow-y-auto"
            ref={surface}
        >
            <section className="app-rise-in rounded-app-xl bg-card shrink-0 overflow-hidden border">
                {view ? (
                    <>
                        <PanelBar
                            docked
                            more={<PlanMenu view={view} />}
                            onClose={onClose}
                            onStep={onStep}
                            position={position ?? ""}
                            title={view.name}
                        />
                        <PlanSummary view={view} />
                    </>
                ) : (
                    <Empty body={detail.pickPurchaseLine} kind="dock" title={detail.pickPurchase} />
                )}
            </section>
        </aside>
    );
}

export function InstallmentsScreen({
    search = EMPTY_SEARCH,
    setSearch = NOOP,
}: {
    search?: InstallmentsSearch;
    setSearch?: SetInstallmentsSearch;
}) {
    return (
        <InstallmentFlowsProvider>
            <InstallmentsList search={search} setSearch={setSearch} />
        </InstallmentFlowsProvider>
    );
}
