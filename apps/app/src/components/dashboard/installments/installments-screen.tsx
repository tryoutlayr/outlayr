import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import FilterHorizontalIcon from "@hugeicons/core-free-icons/FilterHorizontalIcon";
import MoreHorizontalIcon from "@hugeicons/core-free-icons/MoreHorizontalIcon";
import { decimalsFor } from "@outlayr/money/currency";
import { useOnChange, useOnMount } from "@outlayr/shared/lifecycle";
import { useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useAccountFlows } from "@/components/dashboard/accounts/flows";
import { Glyph } from "@/components/dashboard/accounts/glyph";
import { inMain } from "@/components/dashboard/accounts/model";
import { useDateFormat } from "@/components/dashboard/home/format";
import { useWide } from "@/components/dashboard/insights/use-wide";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { PageBar } from "@/components/dashboard/shell/page-bar";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { cn } from "@/lib/utils";
import { useViewport } from "@/lib/viewport";

import { ComingUpHead, ComingUpRows, MonthHeader } from "./coming-up";
import { comingRows, debtFree, installmentsSummary, monthTotals, planById, planViews, visibleRows } from "./model";
import type { ComingRow, InstallmentsSummary, MonthTotal, PlanView } from "./model";
import { PlanRows } from "./plan-list";
import type { InstallmentsSearch, SetInstallmentsSearch } from "./search";
import { PlanPanel } from "./sheet";

type Tab = "plans" | "coming" | "paidOff";

const ALL = "all";
const MONTHS_SHOWN = 8;
const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/;
const NOOP: SetInstallmentsSearch = () => undefined;
const EMPTY_SEARCH: InstallmentsSearch = {};
const monthIndex = (day: string) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;
const TAB_TRIGGER =
    "text-app-label text-muted-foreground data-active:text-app-ink hover:text-app-ink h-full flex-none gap-1.5 rounded-none border-0 bg-transparent px-0 font-medium shadow-none";

const subscribeOnline = (listener: () => void) => {
    window.addEventListener("online", listener);
    window.addEventListener("offline", listener);
    return () => {
        window.removeEventListener("online", listener);
        window.removeEventListener("offline", listener);
    };
};

const useOnline = () =>
    useSyncExternalStore(
        subscribeOnline,
        () => navigator.onLine,
        () => true
    );

function useModel() {
    const { ledger } = useDashboard();
    const views = planViews(ledger);
    return { summary: installmentsSummary(ledger, views), views };
}

function ScreenKpis({ summary }: { summary: InstallmentsSummary }) {
    const { kpi, ui, v2 } = useIntlayer("dashboard-installments");
    const { ledger } = useDashboard();
    const { money: format } = useDisplayFormat();
    const date = useDateFormat();
    const count = summary.active.length;
    const payments = summary.soon.rows.length;
    let activeNote = ui.activePlans({ count });
    if (count === 0) {
        activeNote = ui.activePlansZero;
    } else if (count === 1) {
        activeNote = ui.activePlansOne;
    }
    const { overdue } = summary;
    const cells = [
        {
            key: "left",
            label: kpi.leftToPay,
            value: <span className="app-rise-in">{format(summary.left, ledger.currency)}</span>,
            note: activeNote,
            tone: "",
        },
        {
            key: "soon",
            label: kpi.next30,
            value: <span className="app-rise-in">{format(summary.soon.amount, ledger.currency)}</span>,
            note: payments === 1 ? kpi.paymentsOne : kpi.payments({ count: payments }),
            tone: "",
        },
        {
            key: "overdue",
            label: kpi.overdue,
            value: <span className="app-rise-in">{format(overdue?.amount ?? 0, ledger.currency)}</span>,
            note: overdue ? kpi.since({ date: date.day(overdue.since) }) : kpi.nothingOverdue,
            tone: (overdue?.amount ?? 0) > 0 ? "text-app-warn" : "",
        },
        {
            key: "paid",
            label: kpi.paidSoFar,
            value: <span className="app-rise-in">{format(summary.paid, ledger.currency)}</span>,
            note:
                summary.paid === 0
                    ? v2.noPayments
                    : kpi.ofTotal({ amount: format(summary.scheduled, ledger.currency) }),
            tone: "",
        },
    ];
    return (
        <dl className="border-app-rule grid min-w-0 grid-cols-2 gap-x-6 gap-y-4 border-b py-5 @min-[40rem]:flex @min-[40rem]:items-stretch @min-[40rem]:gap-0 @min-[40rem]:[&>*+*]:border-s @min-[40rem]:[&>*+*]:ps-6">
            {cells.map((cell) => (
                <div className="flex min-w-0 flex-1 flex-col" key={cell.key}>
                    <dt className="text-app-label text-muted-foreground font-medium">{cell.label}</dt>
                    <dd
                        className={cn(
                            "dash-figure text-app-figure mt-1 max-w-full overflow-x-auto overflow-y-hidden font-medium tracking-[-0.02em] whitespace-nowrap",
                            cell.tone
                        )}
                    >
                        {cell.value}
                    </dd>
                    <dd className="text-muted-foreground text-app-label mt-0.5 min-h-4 truncate">{cell.note}</dd>
                </div>
            ))}
        </dl>
    );
}

function AccountFilter({
    accounts,
    onPick,
    value,
}: {
    accounts: readonly PlanView["account"][];
    onPick: (id: string) => void;
    value: string;
}) {
    const { tabs } = useIntlayer("dashboard-installments");
    const phone = useViewport({ below: 40 });
    const picked = accounts.find((account) => account.id === value);
    const items = [
        { label: tabs.allAccounts.value, value: ALL },
        ...accounts.map((account) => ({ label: account.name, value: account.id })),
    ];
    return (
        <Select items={items} onValueChange={(next) => next !== null && onPick(next)} value={picked ? value : ALL}>
            <SelectTrigger
                aria-label={tabs.allAccounts.value}
                className={cn(
                    "border-app-rule bg-app-input text-app-label text-app-ink h-8! w-auto max-w-44 gap-2 shadow-none",
                    phone && "w-8 min-w-0 justify-center px-0 [&>svg:last-child]:hidden"
                )}
                size="sm"
            >
                {phone ? <Glyph icon={FilterHorizontalIcon} size={16} /> : <SelectValue />}
            </SelectTrigger>
            <SelectContent align="end" className="min-w-44">
                {items.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                        {item.label}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}

function ImportButton({ className = "", online }: { className?: string; online: boolean }) {
    const { ui } = useIntlayer("dashboard-installments");
    const { open } = useAccountFlows();
    return (
        <Button
            className={className}
            disabled={!online}
            onClick={() => open({ kind: "scan" })}
            type="button"
            variant="outline"
        >
            {ui.importScreenshot}
        </Button>
    );
}

function NewPurchase() {
    const { newPurchase } = useIntlayer("dashboard-installments");
    const { open } = useAccountFlows();
    return (
        <Button onClick={() => open({ kind: "purchase" })} type="button" variant="default">
            <Glyph icon={Add01Icon} size={16} />
            {newPurchase}
        </Button>
    );
}

function PageMenu({ online }: { online: boolean }) {
    const { menu, title, ui } = useIntlayer("dashboard-installments");
    const { open } = useAccountFlows();
    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={
                    <Button
                        aria-label={menu.more({ name: title.value }).value}
                        size="icon"
                        type="button"
                        variant="ghost"
                    />
                }
            >
                <Glyph icon={MoreHorizontalIcon} size={19} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56 transition-none" sideOffset={4}>
                <DropdownMenuItem disabled={!online} onClick={() => open({ kind: "scan" })}>
                    {ui.importScreenshot}
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

function OfflineLine() {
    const { ui } = useIntlayer("dashboard-installments");
    return <div className="border-app-rule text-app-label border-b py-2.5">{ui.offline}</div>;
}

function EmptyRow({ action, line, title }: { action?: ReactNode; line: string; title: string }) {
    return (
        <div className="border-app-rule flex flex-wrap items-center justify-between gap-x-6 gap-y-4 border-b px-1 py-6">
            <div className="min-w-0">
                <p className="text-app-body font-semibold">{title}</p>
                <p className="text-muted-foreground text-app-label mt-1">{line}</p>
            </div>
            {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
        </div>
    );
}

function DebtFreeLine({ day }: { day: string | null }) {
    const { ui } = useIntlayer("dashboard-installments");
    const date = useDateFormat();
    if (day === null) {
        return null;
    }
    return (
        <div className="text-app-label flex h-12 items-center justify-between gap-3 px-3">
            <span className="text-muted-foreground">{ui.debtFreeBy}</span>
            <span className="dash-figure">{date.full(day)}</span>
        </div>
    );
}

function Toolbar({
    accountId,
    accounts,
    hasPlans,
    onAccount,
    onTab,
    tab,
}: {
    accountId: string;
    accounts: readonly PlanView["account"][];
    hasPlans: boolean;
    onAccount: (id: string) => void;
    onTab: (tab: Tab) => void;
    tab: Tab;
}) {
    const { title, ui, tabs, comingUp } = useIntlayer("dashboard-installments");
    return (
        <div className="border-app-rule flex min-h-12 items-center justify-between gap-3 border-b">
            <Tabs
                className="min-w-0 gap-0"
                onValueChange={(value) => {
                    if (value === "plans" || value === "coming" || value === "paidOff") {
                        onTab(value);
                    }
                }}
                value={tab}
            >
                <TabsList
                    aria-label={title.value}
                    className="gap-5 bg-transparent p-0 group-data-horizontal/tabs:h-12 @min-[40rem]:gap-6"
                    indicatorClassName="bg-app-ink"
                    underline="flush"
                    variant="line"
                >
                    <TabsTrigger className={TAB_TRIGGER} value="plans">
                        {ui.plans}
                    </TabsTrigger>
                    <TabsTrigger className={TAB_TRIGGER} value="coming">
                        {comingUp}
                    </TabsTrigger>
                    <TabsTrigger className={TAB_TRIGGER} value="paidOff">
                        {tabs.paidOff}
                    </TabsTrigger>
                </TabsList>
            </Tabs>
            {hasPlans ? <AccountFilter accounts={accounts} onPick={onAccount} value={accountId} /> : null}
        </div>
    );
}

function PlansBody({
    account,
    active,
    allActive,
    allPaidOff,
    compact,
    free,
    onAccount,
    onOpen,
    onViewPaidOff,
    selected,
}: {
    account: string;
    active: readonly PlanView[];
    allActive: number;
    allPaidOff: number;
    compact: boolean;
    free: string | null;
    onAccount: (id: string) => void;
    onOpen: (planId: string, opener: HTMLButtonElement) => void;
    onViewPaidOff: () => void;
    selected: string | null;
}) {
    const { empty, ui } = useIntlayer("dashboard-installments");
    if (active.length === 0) {
        let action: ReactNode;
        if (account !== ALL && allActive > 0) {
            action = (
                <Button onClick={() => onAccount(ALL)} variant="secondary">
                    {empty.clearFilters}
                </Button>
            );
        } else if (allActive === 0 && allPaidOff > 0) {
            action = (
                <Button onClick={onViewPaidOff} variant="outline">
                    {ui.viewPaidOff}
                </Button>
            );
        }
        return <EmptyRow action={action} line={ui.paidOffEmptyLine.value} title={ui.noActiveTitle.value} />;
    }
    return (
        <>
            <PlanRows compact={compact} onOpen={onOpen} selected={selected} views={active} />
            <DebtFreeLine day={free} />
        </>
    );
}

function PaidOffBody({
    account,
    onAccount,
    onOpen,
    paidOff,
    selected,
}: {
    account: string;
    onAccount: (id: string) => void;
    onOpen: (planId: string, opener: HTMLButtonElement) => void;
    paidOff: readonly PlanView[];
    selected: string | null;
}) {
    const { empty, ui } = useIntlayer("dashboard-installments");
    if (paidOff.length === 0) {
        return (
            <EmptyRow
                action={
                    account === ALL ? undefined : (
                        <Button onClick={() => onAccount(ALL)} variant="secondary">
                            {empty.clearFilters}
                        </Button>
                    )
                }
                line={ui.nothingPaidOffLine.value}
                title={empty.paidOffTitle.value}
            />
        );
    }
    return <PlanRows onOpen={onOpen} selected={selected} views={paidOff} />;
}

function ComingEmptyAction({
    account,
    accountName,
    accountRows,
    activeCount,
    currentMonth,
    month,
    nextMonth,
    onAccount,
    onMonth,
    onViewPaidOff,
    paidOffCount,
}: {
    account: string;
    accountName: string;
    accountRows: readonly ComingRow[];
    activeCount: number;
    currentMonth: string;
    month: string;
    nextMonth: MonthTotal | undefined;
    onAccount: (id: string) => void;
    onMonth: (key: string) => void;
    onViewPaidOff: () => void;
    paidOffCount: number;
}) {
    const { empty, ui } = useIntlayer("dashboard-installments");
    const date = useDateFormat();
    let title: string = empty.comingTitle({ month: date.month(month) }).value;
    let line: string = empty.comingLine.value;
    let action: ReactNode;
    if (activeCount === 0) {
        title = ui.nothingComingTitle.value;
        line = ui.paidOffEmptyLine.value;
        if (paidOffCount > 0) {
            action = (
                <Button onClick={onViewPaidOff} variant="outline">
                    {ui.viewPaidOff}
                </Button>
            );
        }
        return <EmptyRow action={action} line={line} title={title} />;
    }
    const last = debtFree(accountRows);
    if (month !== currentMonth) {
        if (account !== ALL && last) {
            line = ui.lastPayment({ account: accountName, date: date.day(last) }).value;
        }
        action = (
            <Button onClick={() => onMonth(currentMonth)} variant="outline">
                {ui.backTo({ month: date.month(currentMonth) })}
            </Button>
        );
    } else if (account !== ALL) {
        if (last && accountName) {
            line = ui.lastPayment({ account: accountName, date: date.day(last) }).value;
        }
        action = (
            <Button onClick={() => onAccount(ALL)} variant="secondary">
                {empty.clearFilters}
            </Button>
        );
    } else if (nextMonth) {
        action = (
            <Button onClick={() => onMonth(nextMonth.key)} variant="secondary">
                {date.month(nextMonth.key)}
            </Button>
        );
    }
    return <EmptyRow action={action} line={line} title={title} />;
}

function ComingBody({
    account,
    accountName,
    accountRows,
    activeCount,
    currentMonth,
    dock,
    free,
    month,
    months,
    nextMonth,
    onAccount,
    onMonth,
    onOpen,
    onViewPaidOff,
    paidOffCount,
    rows,
    today,
    total,
}: {
    account: string;
    accountName: string;
    accountRows: readonly ComingRow[];
    activeCount: number;
    currentMonth: string;
    dock: string | null;
    free: string | null;
    month: string;
    months: readonly MonthTotal[];
    nextMonth: MonthTotal | undefined;
    onAccount: (id: string) => void;
    onMonth: (key: string) => void;
    onOpen: (planId: string, opener: HTMLButtonElement) => void;
    onViewPaidOff: () => void;
    paidOffCount: number;
    rows: readonly ComingRow[];
    today: string;
    total: string;
}) {
    const header = <MonthHeader month={month} months={months} onMonth={onMonth} today={today} total={total} />;
    if (rows.length === 0) {
        return (
            <>
                {header}
                <ComingEmptyAction
                    account={account}
                    accountName={accountName}
                    accountRows={accountRows}
                    activeCount={activeCount}
                    currentMonth={currentMonth}
                    month={month}
                    nextMonth={nextMonth}
                    onAccount={onAccount}
                    onMonth={onMonth}
                    onViewPaidOff={onViewPaidOff}
                    paidOffCount={paidOffCount}
                />
            </>
        );
    }
    return (
        <>
            {header}
            <ComingUpHead />
            <ComingUpRows month={month} onOpen={onOpen} rows={rows} selected={dock} today={today} />
            <DebtFreeLine day={free} />
        </>
    );
}

export function InstallmentsScreen({
    search = EMPTY_SEARCH,
    setSearch = NOOP,
}: {
    search?: InstallmentsSearch;
    setSearch?: SetInstallmentsSearch;
}) {
    const { title, ui } = useIntlayer("dashboard-installments");
    const { ledger } = useDashboard();
    const { summary, views } = useModel();
    const { money: format } = useDisplayFormat();
    const wide = useWide();
    const online = useOnline();
    const opener = useRef<HTMLButtonElement>(null);
    const list = useRef<HTMLDivElement>(null);
    const [tab, setTab] = useState<Tab>(
        summary.active.length === 0 && summary.paidOff.length > 0 ? "paidOff" : "plans"
    );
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
    const emptyList = views.length === 0;
    const accountsWithPlans = new Set(views.map((view) => view.account.id));
    const account = accountId === ALL || accountsWithPlans.has(accountId) ? accountId : ALL;
    const mineAccount = (view: PlanView) => account === ALL || view.account.id === account;
    const shownSummary = account === ALL ? summary : installmentsSummary(ledger, views.filter(mineAccount));
    const rows = comingRows(views);
    const accountRows = rows.filter(({ plan }) => mineAccount(plan));
    const visible = visibleRows(accountRows, month, ledger.today);
    const free = debtFree(accountRows);
    const freeMonth = free ?? ledger.today;
    const monthCount = Math.max(MONTHS_SHOWN, monthIndex(freeMonth) - monthIndex(ledger.today) + 1);
    const totals: MonthTotal[] = monthTotals(
        accountRows,
        ledger.today,
        monthCount,
        ({ plan, row }) => inMain(ledger, row.remaining, plan.currency).value,
        decimalsFor(ledger.currency)
    );
    const accounts = [
        ...new Map([...summary.active, ...summary.paidOff].map((view) => [view.account.id, view.account])).values(),
    ];

    const dockPlan = search.plan === undefined ? null : planById(views, search.plan);
    const dock = dockPlan?.id ?? null;
    let order: string[];
    if (tab === "coming") {
        order = [...new Set(visible.map(({ plan }) => plan.id))];
    } else if (tab === "plans") {
        order = summary.active.filter(mineAccount).map((view) => view.id);
    } else {
        order = summary.paidOff.filter(mineAccount).map((view) => view.id);
    }
    const at = dock === null ? -1 : order.indexOf(dock);
    let onStep: ((by: 1 | -1) => void) | null = null;
    if (order.length > 1 && at !== -1) {
        onStep = (by) => {
            const id = order[(at + by + order.length) % order.length];
            if (id) {
                opener.current = null;
                if (wide) {
                    openerOf(id)?.focus();
                }
                setSearch({ plan: id }, { replace: true });
            }
        };
    }
    const openerOf = (id: string) => {
        if (opener.current?.dataset.installmentsOpener === id && opener.current.offsetParent !== null) {
            return opener.current;
        }
        const target = [
            ...document.querySelectorAll<HTMLElement>(`[data-row-main][data-installments-opener="${CSS.escape(id)}"]`),
        ].find((each) => each.offsetParent !== null);
        return target ?? list.current;
    };
    const onAccount = (id: string) => {
        setSearch({ account: id === ALL ? null : id }, { replace: true });
    };
    const onMonth = (key: string) => {
        setSearch({ month: key === ledger.today.slice(0, 7) ? null : key }, { replace: true });
    };
    const onOpen = (planId: string, button: HTMLButtonElement) => {
        opener.current = button;
        setSearch({ plan: planId });
    };

    const visibleTotal = format(
        visible.reduce((sum, { plan, row }) => sum + inMain(ledger, row.remaining, plan.currency).value, 0),
        ledger.currency
    );
    const currentMonth = ledger.today.slice(0, 7);
    const nextMonth = totals.find((each) => each.key !== month && each.total > 0);
    const accountName = accounts.find((each) => each.id === account)?.name ?? "";
    const activeShown = shownSummary.active;
    const paidOffShown = shownSummary.paidOff;

    let body: ReactNode;
    if (tab === "plans") {
        body = (
            <PlansBody
                account={account}
                active={activeShown}
                allActive={summary.active.length}
                allPaidOff={summary.paidOff.length}
                compact={wide && dock !== null}
                free={free}
                onAccount={onAccount}
                onOpen={onOpen}
                onViewPaidOff={() => setTab("paidOff")}
                selected={dock}
            />
        );
    } else if (tab === "coming") {
        body = (
            <ComingBody
                account={account}
                accountName={accountName}
                accountRows={accountRows}
                activeCount={activeShown.length}
                currentMonth={currentMonth}
                dock={dock}
                free={free}
                month={month}
                months={totals}
                nextMonth={nextMonth}
                onAccount={onAccount}
                onMonth={onMonth}
                onOpen={onOpen}
                onViewPaidOff={() => setTab("paidOff")}
                paidOffCount={summary.paidOff.length}
                rows={visible}
                today={ledger.today}
                total={visibleTotal}
            />
        );
    } else {
        body = (
            <PaidOffBody
                account={account}
                onAccount={onAccount}
                onOpen={onOpen}
                paidOff={paidOffShown}
                selected={dock}
            />
        );
    }

    return (
        <main
            className="app-page-in @container flex min-h-dvh min-w-0 flex-col px-4 pb-5 sm:px-6 sm:pb-6"
            style={wide && dockPlan !== null ? { paddingInlineEnd: 412 } : undefined}
        >
            <div className="border-b">
                <PageBar title={title}>
                    <span className="@max-[39.99rem]:hidden">
                        <ImportButton online={online} />
                    </span>
                    <NewPurchase />
                    <span className="@min-[40rem]:hidden">
                        <PageMenu online={online} />
                    </span>
                </PageBar>
            </div>
            {online ? null : <OfflineLine />}
            {emptyList ? (
                <div className="mt-8">
                    <EmptyRow line={ui.noPlansLine.value} title={ui.noPlansTitle.value} />
                </div>
            ) : (
                <>
                    <ScreenKpis summary={shownSummary} />
                    <Toolbar
                        accountId={account}
                        accounts={accounts}
                        hasPlans={views.length > 0}
                        onAccount={onAccount}
                        onTab={(next) => setTab(next)}
                        tab={tab}
                    />
                    <div className="outline-none" data-installments-list ref={list} tabIndex={-1}>
                        <div className="app-swap-in min-w-0" key={`${tab}-${month}-${account}`}>
                            {body}
                        </div>
                    </div>
                </>
            )}
            {emptyList ? null : (
                <PlanPanel
                    docked={wide}
                    onClose={() => setSearch({ plan: null })}
                    onStep={onStep}
                    openerOf={openerOf}
                    view={dockPlan}
                />
            )}
        </main>
    );
}
