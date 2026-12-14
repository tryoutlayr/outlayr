import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import ArrowDataTransferHorizontalIcon from "@hugeicons/core-free-icons/ArrowDataTransferHorizontalIcon";
import BankIcon from "@hugeicons/core-free-icons/BankIcon";
import CalendarCheckIn01Icon from "@hugeicons/core-free-icons/CalendarCheckIn01Icon";
import CreditCardIcon from "@hugeicons/core-free-icons/CreditCardIcon";
import Upload04Icon from "@hugeicons/core-free-icons/Upload04Icon";
import Wallet05Icon from "@hugeicons/core-free-icons/Wallet05Icon";
import { useEventListener } from "@outlayr/shared/lifecycle";
import { Link } from "@tanstack/react-router";
import { Button } from "panelui-web/button";
import { Frame } from "panelui-web/frame";
import { Menu } from "panelui-web/menu";
import { useState } from "react";
import { useIntlayer } from "react-intlayer";

import { Empty } from "@/components/dashboard/home/empty";
import { useDateFormat, useWholeMoney } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { PageBar } from "@/components/dashboard/shell/page-bar";
import { LookTile } from "@/components/ledger/tiles";
import { MenuContent } from "@/components/ui/menu-content";
import { RECENT_DAYS } from "@/lib/account-view";
import { useNumberLocale } from "@/lib/exchange-locale";
import { addDays } from "@/lib/ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";
import { wholePercentFormat } from "@/lib/percent-format";
import { useViewport } from "@/lib/viewport";

import { useDocked } from "../insights/use-wide";
import { PanelAside } from "../panel-aside";
import { RollingMoney } from "../transactions/rolling-money";
import { IME_KEY_CODE } from "../transactions/tag-picker";
import { AccountDock } from "./account-dock";
import { AccountsTable, ArchivedCard, RelatedPanels } from "./accounts-table";
import { Card, ICON_TILE, ROW, Section } from "./accounts-ui";
import { useAccountFlows } from "./flows";
import { Glyph } from "./glyph";
import {
    accountRows,
    accountsWorth,
    archivedRows,
    creditLine,
    groupRows,
    rangeDays,
    sortRows,
    storedSort,
    upcomingRows,
    worthSeries,
} from "./model";
import type { AccountRow, AccountsModel, AccountSort, UpcomingRow } from "./model";
import { MetricBand, MetricTile } from "./parts";
import type { AccountsSearch, AccountsTab } from "./search";
import { WorthChart } from "./worth-chart";

const UPCOMING_DAYS = 30;
const UPCOMING_ROWS = 5;
const LIST_CHART = 4.2;
const TYPING =
    "input, textarea, select, [contenteditable=true], [role=listbox], [role=menu], [role=dialog], [role=alertdialog]";

function useAccountsModel(): AccountsModel {
    const { ledger, overview, accountWorth } = useDashboard();
    const rows = accountRows(ledger, overview);
    const { assets, cards } = groupRows(rows);
    const { before, changes, now, recent } = accountWorth ?? accountsWorth(ledger, RECENT_DAYS);
    return {
        archived: archivedRows(ledger),
        assets,
        before,
        cards,
        changes,
        multi: rows.some((row) => row.currency !== ledger.currency),
        now,
        recent,
        rows,
    };
}

const TILE_LINK = "block min-w-0 rounded-app-xl outline-none focus-visible:ring-2 focus-visible:ring-ring";

function Kpis({ model }: { model: AccountsModel }) {
    const { ledger } = useDashboard();
    const { detail, kpi, list } = useIntlayer("dashboard-accounts");
    const { money } = useDisplayFormat();
    const { whole } = useWholeMoney(ledger.currency);
    const net = model.now?.net ?? 0;
    const gained = net - (model.before?.net ?? 0);
    const assetsValue = model.now?.own ?? 0;
    const cash = model.now?.held ?? 0;
    const assets = model.assets.length;
    const owed = model.cards.reduce((sum, row) => sum + Math.max(0, -row.value), 0);
    const credit = creditLine(ledger, model.cards);
    const used = model.cards.reduce((sum, row) => sum + (row.creditLimit === null ? 0 : Math.max(0, -row.value)), 0);
    const missingLimit = model.cards.length === 0 ? kpi.noCards : undefined;
    const percent = wholePercentFormat(useNumberLocale());
    const creditShare = credit && credit.limit > 0 ? used / credit.limit : 0;
    return (
        <MetricBand className="max-sm:[&>:not(:first-child)]:hidden">
            <Link className={TILE_LINK} to="/accounts/net-worth" viewTransition={viewTransition("push-left")}>
                <MetricTile
                    caption={kpi.in30({ amount: money(gained, ledger.currency, "always") })}
                    color="var(--color-app-worth)"
                    icon={Wallet05Icon}
                    label={kpi.netWorth}
                    ratio={assetsValue > 0 ? net / assetsValue : 0}
                    value={<RollingMoney currency={ledger.currency} value={net} />}
                />
            </Link>
            <MetricTile
                caption={assets === 1 ? list.oneAccount : kpi.accounts({ count: assets })}
                color="var(--color-app-income)"
                icon={BankIcon}
                label={kpi.cashSavings}
                ratio={assetsValue > 0 ? cash / assetsValue : 0}
                value={<RollingMoney currency={ledger.currency} value={cash} />}
            />
            <MetricTile
                caption={
                    credit ? (
                        <>
                            {credit.exact ? null : "~"}
                            {detail.ofLimit({ limit: whole(credit.limit), percent: percent(creditShare) })}
                        </>
                    ) : (
                        missingLimit
                    )
                }
                color="var(--color-app-trace)"
                icon={CreditCardIcon}
                label={kpi.creditBalance}
                ratio={credit && credit.limit > 0 ? used / credit.limit : 0}
                value={<RollingMoney currency={ledger.currency} value={owed} />}
            />
        </MetricBand>
    );
}

function BalanceHistory() {
    const { ledger } = useDashboard();
    const { detail, kpi } = useIntlayer("dashboard-accounts");
    const data = worthSeries(ledger, rangeDays(ledger, "sixMonths")).map((point) => ({
        day: point.day,
        value: point.net,
    }));
    return (
        <Section
            title={
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    {detail.history}
                    <span className="text-muted-foreground text-app-caption inline-flex items-center gap-1.5 font-normal">
                        <i
                            aria-hidden
                            className="h-0.5 w-3 rounded-full"
                            style={{ background: "var(--color-app-worth)" }}
                        />
                        {kpi.netWorth}
                    </span>
                </span>
            }
        >
            <div className="app-chart-in">
                <WorthChart
                    aspectRatio={LIST_CHART}
                    color="var(--color-app-worth)"
                    data={data}
                    label={kpi.netWorth.value}
                    range="sixMonths"
                />
            </div>
        </Section>
    );
}

function UpcomingLead({ row }: { row: UpcomingRow }) {
    if (row.source.kind === "charge") {
        return <LookTile look={row.source.charge.look} plain size="lg" />;
    }
    return (
        <span className={ICON_TILE}>
            {row.source.kind === "statement" ? (
                <Glyph icon={CreditCardIcon} size={14} />
            ) : (
                <Glyph icon={CalendarCheckIn01Icon} size={14} />
            )}
        </span>
    );
}

export function UpcomingCard({ accountId, showEmpty = false }: { accountId?: string; showEmpty?: boolean }) {
    const { ledger, overview } = useDashboard();
    const { list } = useIntlayer("dashboard-accounts");
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const horizon = addDays(ledger.today, UPCOMING_DAYS);
    const rows = upcomingRows(ledger, overview, horizon, accountId).slice(0, UPCOMING_ROWS);
    if (rows.length === 0) {
        return showEmpty ? (
            <Card title={list.upcoming}>
                <p className="text-muted-foreground text-app-label p-4">{list.nothingScheduled}</p>
            </Card>
        ) : null;
    }
    const unvalued = rows.some((row) => row.value === null);
    const total = rows.reduce((sum, row) => sum + (row.value ?? 0) * (row.income ? -1 : 1), 0);
    const titleOf = ({ source }: UpcomingRow) => {
        if (source.kind === "charge") {
            return source.charge.note;
        }
        if (source.kind === "statement") {
            return accountId ? list.payment : source.accountName;
        }
        const name = source.name || list.planFallback.value;
        return source.sequence > 0 ? list.planNth({ count: source.count, name, sequence: source.sequence }) : name;
    };
    return (
        <Card aside={unvalued ? null : money(total, overview.upcoming.currency)} title={list.upcoming}>
            <div className="px-4 pb-1.5">
                {rows.map((row) => (
                    <div className={ROW} key={row.id}>
                        <UpcomingLead row={row} />
                        <span className="min-w-0 truncate">{titleOf(row)}</span>
                        <span
                            className={`font-mono font-normal whitespace-nowrap tabular-nums ${row.day < ledger.today ? "text-app-spend" : "text-muted-foreground"}`}
                        >
                            {date.day(row.day)}
                        </span>
                        <span
                            className={`ml-auto font-mono whitespace-nowrap tabular-nums ${row.income ? "text-app-income" : ""} ${row.day < ledger.today ? "text-app-spend" : ""}`}
                        >
                            {money(row.amount, row.currency)}
                        </span>
                    </div>
                ))}
            </div>
        </Card>
    );
}

export function EmptyAccounts() {
    const { actions, empty } = useIntlayer("dashboard-accounts");
    const { open } = useAccountFlows();
    return (
        <Frame className="min-w-0 flex-1" variant="plain">
            <Frame.Panel className="flex flex-1 flex-col">
                <Empty
                    action={
                        <Button onClick={() => open({ kind: "create", type: "bank" })}>
                            <Glyph icon={Add01Icon} size={16} />
                            {actions.addAccount}
                        </Button>
                    }
                    body={empty.line}
                    kind="list"
                    title={empty.title}
                />
            </Frame.Panel>
        </Frame>
    );
}

function AddAccountMenu() {
    const { actions, columns, flows } = useIntlayer("dashboard-accounts");
    const { open } = useAccountFlows();
    return (
        <Menu>
            <Menu.Trigger render={<Button />}>
                <Glyph icon={Add01Icon} size={16} />
                {actions.addAccount}
            </Menu.Trigger>
            <MenuContent align="end" className="w-58" sideOffset={4}>
                <Menu.Item onClick={() => open({ kind: "create", type: "bank" })}>
                    <Glyph icon={BankIcon} size={16} />
                    {columns.account}
                </Menu.Item>
                <Menu.Item onClick={() => open({ kind: "create", type: "card" })}>
                    <Glyph icon={CreditCardIcon} size={16} />
                    {flows.cardOrLoan}
                </Menu.Item>
                <Menu.Item onClick={() => open({ kind: "purchase" })}>
                    <Glyph icon={CalendarCheckIn01Icon} size={16} />
                    {flows.purchaseInInstallments}
                </Menu.Item>
            </MenuContent>
        </Menu>
    );
}

export function AccountsScreen({
    account,
    onSearch,
    tab,
}: {
    account?: string;
    onSearch: (next: AccountsSearch, options?: { replace?: boolean }) => void;
    tab: AccountsTab;
}) {
    const { ledger } = useDashboard();
    const { actions, list } = useIntlayer("dashboard-accounts");
    const model = useAccountsModel();
    const { open } = useAccountFlows();
    const docked = useDocked();
    // Phones stack the chart above the list. The DOM follows, since streamed HTML paints before later blocks arrive.
    const phone = useViewport({ below: 40 });
    // Tied to the row it moved to, so a Back or tab restore never replays the slide.
    const [step, setStep] = useState<{ dir: "next" | "prev"; id: string } | undefined>(undefined);
    const sort: AccountSort = storedSort(ledger);
    const assets = sortRows(model.assets, sort);
    const cards = sortRows(model.cards, sort);
    const all = [...assets, ...cards];
    const byTab: Record<AccountsTab, readonly AccountRow[]> = { all, archived: [], cards, cash: assets };
    const visible = byTab[tab];
    const selected = visible.find((row) => row.id === account) ?? visible[0] ?? null;
    const index = selected ? visible.findIndex((row) => row.id === selected.id) : -1;
    const empty = all.length === 0;

    const onTab = (next: AccountsTab) => {
        setStep(undefined);
        const nextRows = byTab[next];
        const kept = nextRows.some((row) => row.id === account) ? account : nextRows[0]?.id;
        onSearch({ account: kept, tab: next === "all" ? undefined : next });
    };
    const select = (id: string, options?: { replace?: boolean }) => {
        setStep(undefined);
        onSearch({ account: id }, options);
    };
    const go = (by: 1 | -1) => {
        if (!docked || visible.length === 0) {
            return;
        }
        const at = index === -1 ? 0 : index + by;
        const next = visible[Math.max(0, Math.min(visible.length - 1, at))];
        if (!next || next.id === selected?.id) {
            return;
        }
        setStep({ dir: by === 1 ? "next" : "prev", id: next.id });
        onSearch({ account: next.id }, { replace: true });
    };
    useEventListener(
        (listener) => {
            document.addEventListener("keydown", listener);
            return () => document.removeEventListener("keydown", listener);
        },
        (event: KeyboardEvent) => {
            if (
                !docked ||
                event.isComposing ||
                event.keyCode === IME_KEY_CODE ||
                event.metaKey ||
                event.ctrlKey ||
                event.altKey ||
                (event.target instanceof Element && event.target.closest(TYPING))
            ) {
                return;
            }
            if (event.key === "j" || event.key === "k") {
                event.preventDefault();
                go(event.key === "j" ? 1 : -1);
            }
        }
    );

    return (
        // A fixed track (dock 392, less 24 bled into the padding, plus its 8 margin) holds the dock's room while the
        // streamed HTML paints without it.
        <main
            className={`min-h-dvh min-w-0 items-start gap-4 px-4 pb-6 sm:px-6 ${
                docked && !empty ? "grid grid-cols-[minmax(0,1fr)_376px]" : "flex"
            }`}
        >
            <div className="@container flex min-h-dvh min-w-0 flex-1 flex-col gap-4">
                <PageBar title={list.title}>
                    {empty ? (
                        <Button
                            nativeButton={false}
                            render={<Link to="/import" viewTransition={viewTransition("push-left")} />}
                        >
                            <Glyph icon={Upload04Icon} className="text-muted-foreground" size={16} />
                            {actions.import}
                        </Button>
                    ) : (
                        <Button onClick={() => open({ kind: "transfer" })} variant="outline">
                            <Glyph icon={ArrowDataTransferHorizontalIcon} className="text-muted-foreground" size={16} />
                            {actions.transfer}
                        </Button>
                    )}
                    {empty ? null : <AddAccountMenu />}
                </PageBar>
                <Kpis model={model} />
                {empty ? (
                    <div className="flex flex-1 flex-col gap-4">
                        <EmptyAccounts />
                        <ArchivedCard />
                    </div>
                ) : (
                    <>
                        {phone ? <BalanceHistory /> : null}
                        <div>
                            <AccountsTable
                                model={model}
                                onSelect={select}
                                selectedId={docked ? (selected?.id ?? null) : null}
                                sort={sort}
                                tab={tab}
                                onTab={onTab}
                            />
                        </div>
                        {phone ? null : <BalanceHistory />}
                        <div className="empty:hidden">
                            <RelatedPanels cards={model.cards} tab={tab} />
                        </div>
                    </>
                )}
            </div>
            {docked && selected ? (
                <AccountDock
                    change={model.changes.get(selected.id) ?? 0}
                    index={index}
                    onStep={go}
                    row={selected}
                    rows={visible}
                    step={step?.id === selected.id ? step.dir : undefined}
                />
            ) : null}
            {/* A tab with no rows keeps the dock's width, so the chart and table don't widen under the pointer. */}
            {docked && !selected && !empty ? <PanelAside animate={false}>{null}</PanelAside> : null}
        </main>
    );
}
