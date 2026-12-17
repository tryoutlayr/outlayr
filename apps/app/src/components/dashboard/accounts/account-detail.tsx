import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import Archive02Icon from "@hugeicons/core-free-icons/Archive02Icon";
import ArrowDataTransferHorizontalIcon from "@hugeicons/core-free-icons/ArrowDataTransferHorizontalIcon";
import ArrowLeft02Icon from "@hugeicons/core-free-icons/ArrowLeft02Icon";
import ArrowUpRight01Icon from "@hugeicons/core-free-icons/ArrowUpRight01Icon";
import BalanceScaleIcon from "@hugeicons/core-free-icons/BalanceScaleIcon";
import BankIcon from "@hugeicons/core-free-icons/BankIcon";
import Clock01Icon from "@hugeicons/core-free-icons/Clock01Icon";
import Delete02Icon from "@hugeicons/core-free-icons/Delete02Icon";
import Invoice01Icon from "@hugeicons/core-free-icons/Invoice01Icon";
import MoreHorizontalCircle01Icon from "@hugeicons/core-free-icons/MoreHorizontalCircle01Icon";
import MoreHorizontalIcon from "@hugeicons/core-free-icons/MoreHorizontalIcon";
import PencilEdit01Icon from "@hugeicons/core-free-icons/PencilEdit01Icon";
import Tag01Icon from "@hugeicons/core-free-icons/Tag01Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import TransactionHistoryIcon from "@hugeicons/core-free-icons/TransactionHistoryIcon";
import { decimalsFor } from "@outlayr/money/currency";
import { entryLook } from "@outlayr/money/ledger-log";
import { isoDay } from "@outlayr/money/ledger-zone";
import { roundMoney } from "@outlayr/money/round";
import { useMirror } from "@outlayr/shared/lifecycle";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Toast } from "panelui-web/toast";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { DebtFlowsProvider } from "@/components/dashboard/debts/debt-flows";
import { useDebtFlows } from "@/components/dashboard/debts/flow-context";
import { takesPayoffPlan } from "@/components/dashboard/debts/model";
import { timeOfDay, titled, useDateFormat, useMonthYear } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { StatusBars } from "@/components/dashboard/shell/status-bars";
import { EntrySheet } from "@/components/dashboard/transactions/entry-sheet";
import type { EntryStart } from "@/components/dashboard/transactions/entry-sheet";
import { rowOf } from "@/components/dashboard/transactions/model";
import { RollingMoney } from "@/components/dashboard/transactions/rolling-money";
import { deleteToasts, useDeleteEntries } from "@/components/dashboard/transactions/use-delete";
import { CATEGORY_ICONS } from "@/components/ledger/category-icons";
import { AccountTile } from "@/components/ledger/tiles";
import { Button } from "@/components/ui/button";
import { DialogFrame } from "@/components/ui/dialog";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Progress } from "@/components/ui/progress";
import { bankOverviewQuery } from "@/lib/account-state";
import { checkedAccount } from "@/lib/account-writes";
import { bankBalanceGap, linkedBankForAccount } from "@/lib/bank-balance";
import { editableDoc } from "@/lib/bulk-writes";
import { currencyOptionsFor } from "@/lib/currency-pick";
import { openAccounts } from "@/lib/dashboard-series-ledger";
import { isPlanPurchase } from "@/lib/entry-writes";
import { useNumberLocale } from "@/lib/exchange-locale";
import { addDays } from "@/lib/ledger";
import { useSyncedThrough } from "@/lib/ledger-db";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";
import { newTransferValues } from "@/lib/transfer-create";
import { cn } from "@/lib/utils";

import { useAccountFlows } from "./flows";
import { Glyph } from "./glyph";
import type { AccountEntry, AccountRow, WorthRange, PlanRow } from "./model";
import {
    accountEntries,
    accountRows,
    accountSeries,
    balanceRows,
    cardCreditUse,
    cardPayAmounts,
    checkBalances,
    checkedAge,
    flowsOf,
    inMain,
    isCard,
    monthStart,
    openCycle,
    periodChange,
    periodFlows,
    plansOn,
    rangeDays,
    ratesFor,
    spentByCategory,
    spentByCategoryAfter,
    statementOf,
} from "./model";
import { moveTargets } from "./move-entries";
import { Segments } from "./parts";
import { WorthChart } from "./worth-chart";

const DETAIL_CHART = 778 / 172;
const FOREIGN_CHART = 778 / 256;
const LINK_BUTTON = "text-muted-foreground hover:text-app-ink -me-2 h-7 px-2";
const ORDER_1 = "order-1 @[48rem]:order-[0]";
const ORDER_2 = "order-2 @[48rem]:order-[0]";
const ORDER_3 = "order-3 @[48rem]:order-[0]";
const ORDER_4 = "order-4 @[48rem]:order-[0]";
const ORDER_5 = "order-5 @[48rem]:order-[0]";

const toneOf = (value: number) => {
    if (value > 0) {
        return "text-app-income";
    }
    if (value < 0) {
        return "text-app-spend";
    }
    return "text-muted-foreground";
};

function useCurrencyName() {
    const { locale } = useLocale();
    return (code: string) => currencyOptionsFor([code], locale)[0]?.label ?? code;
}

function rateNumber(value: number, locale: string) {
    return new Intl.NumberFormat(locale, {
        maximumFractionDigits: 4,
        minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    }).format(value);
}

function SectionHead({ right, title }: { right?: ReactNode; title: ReactNode }) {
    return (
        <div className="flex min-h-9 items-center justify-between gap-3 border-b">
            <h2 className="text-app-label min-w-0 font-semibold wrap-anywhere">{title}</h2>
            {right}
        </div>
    );
}

function Section({
    children,
    className,
    right,
    title,
}: {
    children: ReactNode;
    className?: string;
    right?: ReactNode;
    title: ReactNode;
}) {
    return (
        <section className={cn("min-w-0", className)}>
            <SectionHead right={right} title={title} />
            {children}
        </section>
    );
}

function Line({
    label,
    strong = false,
    tone = "",
    value,
}: {
    label: ReactNode;
    strong?: boolean;
    tone?: string;
    value: ReactNode;
}) {
    return (
        <div className="text-app-label flex min-h-11 items-center justify-between gap-3 border-b py-2.5">
            <span
                className={cn("min-w-0 wrap-anywhere", strong ? "text-app-ink font-semibold" : "text-muted-foreground")}
            >
                {label}
            </span>
            <span
                className={cn(
                    "max-w-[65%] shrink-0 overflow-x-auto overflow-y-hidden font-mono font-medium whitespace-nowrap tabular-nums",
                    strong && "font-semibold",
                    tone
                )}
            >
                {value}
            </span>
        </div>
    );
}

function BandCell({
    children,
    figure,
    label,
    tone = "",
}: {
    children?: ReactNode;
    figure: ReactNode;
    label: ReactNode;
    tone?: string;
}) {
    return (
        <div className="grid min-w-0 gap-1">
            <span className="text-app-label font-medium">{label}</span>
            <span
                className={cn(
                    "text-app-figure block max-w-full min-w-0 overflow-x-auto overflow-y-hidden font-mono font-[550] tracking-tight whitespace-nowrap tabular-nums",
                    tone
                )}
            >
                {figure}
            </span>
            {children ? (
                <span className="text-muted-foreground text-app-caption flex min-h-4 flex-wrap items-center gap-1.5">
                    {children}
                </span>
            ) : null}
        </div>
    );
}

function BalanceBand({ row }: { row: AccountRow }) {
    const { ledger } = useDashboard();
    const { actions, books, detail } = useIntlayer("dashboard-accounts");
    const date = useDateFormat();
    const { open } = useAccountFlows();
    const age = checkedAge(row.checkedAt, ledger);
    const never = age.state === "never";
    const stale = age.state === "stale";
    const needsCheck = stale || never;
    const { checkedAt } = row;
    const flows = flowsOf(ledger, row.id);
    const after = checkedAt === null ? flows : flows.filter((flow) => flow.at > checkedAt);
    const { ledgerAt, since } = checkBalances(ledger, row);
    const [historyOpen, setHistoryOpen] = useState(false);
    const foreign = row.currency !== ledger.currency;
    const priced = !foreign || ratesFor(ledger, [row.currency]).some((rate) => rate.rate > 0);
    let checkedLine: ReactNode;
    if (never) {
        checkedLine = (
            <span className="inline-flex items-center gap-1.5" data-motion="dissolve" key="never">
                <Glyph icon={Clock01Icon} className="text-app-warn shrink-0" size={14} />
                <span className="text-app-warn">{detail.notChecked}</span>
            </span>
        );
    } else {
        const at = row.checkedAt ?? ledger.now;
        const day = date.day(isoDay(at, ledger.offsetAt(at)));
        checkedLine = (
            <span className="inline-flex items-center gap-1.5" data-motion="dissolve" key={day}>
                <Glyph
                    icon={stale ? Clock01Icon : Tick02Icon}
                    className={cn("shrink-0", stale && "text-app-warn")}
                    size={14}
                />
                <span className={cn(stale && "text-app-warn", "font-mono tabular-nums")}>{day}</span>
            </span>
        );
    }
    let balanceDetail: ReactNode;
    if (!foreign) {
        balanceDetail = <span className="font-mono tabular-nums">{row.currency}</span>;
    } else if (priced) {
        balanceDetail = (
            <span className="font-mono tabular-nums">
                <RollingMoney currency={ledger.currency} value={inMain(ledger, row.balance, row.currency).value} />{" "}
                {ledger.currency}
            </span>
        );
    } else {
        balanceDetail = <span className="text-app-warn">{books.noRate}</span>;
    }
    return (
        <>
            <div className="grid grid-cols-2 gap-x-4 gap-y-4 border-b py-4 @[48rem]:grid-cols-3 @[48rem]:gap-x-0 @[48rem]:gap-y-0 @[48rem]:py-5.5">
                <BandCell
                    figure={<RollingMoney currency={row.currency} value={ledgerAt} />}
                    label={never ? detail.opening : detail.ledgerAtCheck}
                    tone="text-muted-foreground"
                >
                    {checkedLine}
                </BandCell>
                <div className="@[48rem]:border-app-rule @[48rem]:pl-app-gutter min-w-0 @[48rem]:border-l">
                    <BandCell
                        figure={<RollingMoney currency={row.currency} sign="always" value={since} />}
                        label={detail.sinceCheck}
                        tone={toneOf(since)}
                    >
                        <span>{detail.entryCount({ count: after.length })}</span>
                    </BandCell>
                </div>
                <div className="@[48rem]:border-app-rule @[48rem]:pl-app-gutter col-span-2 flex min-w-0 items-start justify-between gap-4 @[48rem]:col-span-1 @[48rem]:items-center @[48rem]:border-l">
                    <BandCell
                        figure={<RollingMoney currency={row.currency} value={row.balance} />}
                        label={isCard(row) || row.kind === "liability" ? detail.balance : detail.balanceNow}
                        tone={row.balance < 0 ? "text-app-spend" : ""}
                    >
                        {balanceDetail}
                    </BandCell>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                        <Button
                            className="mt-0.5 shrink-0 @[48rem]:mt-0"
                            onClick={() => open({ accountId: row.id, kind: "check" })}
                            variant={needsCheck ? "default" : "outline"}
                        >
                            {actions.check}
                        </Button>
                        <Button className={LINK_BUTTON} onClick={() => setHistoryOpen(true)} size="sm" variant="ghost">
                            <Glyph icon={TransactionHistoryIcon} className="text-muted-foreground" size={15} />
                            {detail.historyLink}
                        </Button>
                    </div>
                </div>
            </div>
            <HistoryDialog onOpenChange={setHistoryOpen} open={historyOpen} row={row} />
        </>
    );
}

function BankSaysRow({ row }: { row: AccountRow }) {
    const { ledger } = useDashboard();
    const { detail, flows } = useIntlayer("dashboard-accounts");
    const { data } = useQuery(bankOverviewQuery);
    const { money, clockTime } = useDisplayFormat();
    const committer = useLedgerCommitter();
    const date = useDateFormat();
    const [busy, setBusy] = useState(false);
    const syncedThrough = useSyncedThrough();
    const linked = data ? linkedBankForAccount(data.accounts, row.id) : null;
    const balance = linked?.account.balance ?? null;
    if (!linked || !balance) {
        return null;
    }
    const gap = bankBalanceGap({
        bank: balance,
        currency: row.currency,
        filedSeq: linked.account.filedSeq,
        linkedCount: linked.count,
        pendingIds: linked.account.pendingIds,
        rows: balanceRows(ledger, row.id),
        syncedThrough,
        total: row.balance,
        transactionsAsOf: linked.account.transactionsAsOf,
        transferLegs: linked.account.transferLegs,
        transferLegsComplete: linked.account.transferLegsComplete,
    });
    if (!gap) {
        return null;
    }
    const owed = row.kind !== "asset";
    const offset = ledger.offsetAt(balance.asOf);
    const day = isoDay(balance.asOf, offset);
    const when = day === ledger.today ? clockTime(timeOfDay(balance.asOf, offset)) : date.day(day);
    const figure = money(gap.bankAmount, row.currency);
    const difference = money(Math.abs(gap.difference), row.currency);
    const more = owed ? gap.difference < 0 : gap.difference > 0;
    const lineCopy = more
        ? { owed: detail.bankMoreOwed, plain: detail.bankMore }
        : { owed: detail.bankLessOwed, plain: detail.bankLess };
    const match = () => {
        if (busy) {
            return;
        }
        const account = ledger.books.accounts.find((each) => each.localId === row.id);
        if (!account) {
            return;
        }
        // oxlint-disable-next-line react/purity -- runs on a click, not during render.
        const at = Date.now();
        setBusy(true);
        const commit = committer.commitWithUndo(
            checkedAccount(
                committer.current().books,
                account,
                {
                    amount: gap.difference,
                    id: crypto.randomUUID(),
                    note: detail.matchedBank({ bank: linked.account.institution }).value,
                },
                at,
                balance.asOf
            ),
            {
                failed: flows.checkFailed({ name: row.name }).value,
                text: flows.checkedAdjusted({ amount: difference, name: row.name }).value,
            }
        );
        void commit.settled.then(() => setBusy(false));
    };
    return (
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 border-b py-3">
            <Glyph icon={BankIcon} className="text-app-warn shrink-0" size={16} />
            <span className="text-app-label min-w-0 flex-1 basis-40 wrap-anywhere">
                <span className="text-muted-foreground block">
                    {detail.bankSays({ bank: linked.account.institution, when })}
                </span>
                <span className="block">{(owed ? lineCopy.owed : lineCopy.plain)({ amount: difference })}</span>
            </span>
            <span className="text-app-label shrink-0 font-mono font-medium tabular-nums">{figure}</span>
            <Button className="shrink-0" disabled={busy} onClick={match} size="sm" variant="outline">
                {detail.match}
            </Button>
        </div>
    );
}

function EntryGlyph({ entry }: { entry: AccountEntry }) {
    const { ledger } = useDashboard();
    if (entry.kind !== "entry") {
        return (
            <Glyph
                icon={entry.adjustment ? BalanceScaleIcon : ArrowDataTransferHorizontalIcon}
                className="text-muted-foreground shrink-0"
                size={18}
            />
        );
    }
    const source = ledger.books.transactions.find((row) => row.localId === entry.rowId);
    const category = ledger.books.categories.find((row) => row.localId === source?.categoryId);
    const look = source ? entryLook(source, category) : null;
    const icon = look?.icon ? CATEGORY_ICONS.get(look.icon) : undefined;
    if (icon) {
        return <Glyph icon={icon} className="text-muted-foreground shrink-0" size={18} />;
    }
    if (look?.emoji) {
        return (
            <span aria-hidden className="shrink-0 text-base leading-none">
                {look.emoji}
            </span>
        );
    }
    return <Glyph icon={MoreHorizontalCircle01Icon} className="text-muted-foreground shrink-0" size={18} />;
}

function EntryActions({
    entry,
    onDelete,
    onOpen,
}: {
    entry: AccountEntry;
    onDelete: () => void;
    onOpen: (start?: EntryStart) => void;
}) {
    const { ledger } = useDashboard();
    const { actions } = useIntlayer("dashboard-accounts");
    const row = rowOf(ledger, entry.rowId);
    const isEntry = row !== null && !("fromId" in row);
    const doc = isEntry ? editableDoc(ledger.books, row.id) : undefined;
    const editable = doc !== undefined;
    const planPurchase = doc !== undefined && isPlanPurchase(ledger.books, doc);
    return (
        <>
            <DropdownMenuItem disabled={entry.outside} onClick={() => onOpen()}>
                <Glyph icon={ArrowUpRight01Icon} size={16} />
                {actions.open}
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!editable} onClick={() => onOpen("edit")}>
                <Glyph icon={PencilEdit01Icon} size={16} />
                {actions.edit}
            </DropdownMenuItem>
            {isEntry || entry.outside ? (
                <DropdownMenuItem disabled={!editable} onClick={() => onOpen("category")}>
                    <Glyph icon={Tag01Icon} size={16} />
                    {actions.changeCategory}
                </DropdownMenuItem>
            ) : null}
            {!planPurchase && (isEntry || entry.outside) && openAccounts(ledger.books).length > 1 ? (
                <DropdownMenuItem disabled={!editable} onClick={() => onOpen("account")}>
                    <Glyph icon={BankIcon} size={16} />
                    {actions.moveToAccount}
                </DropdownMenuItem>
            ) : null}
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled={entry.outside} onClick={onDelete} variant="destructive">
                <Glyph icon={Delete02Icon} size={16} />
                {actions.delete}
            </DropdownMenuItem>
        </>
    );
}

function EntryMenu({
    entry,
    name,
    onDelete,
    onOpen,
}: {
    entry: AccountEntry;
    name: string;
    onDelete: () => void;
    onOpen: (start?: EntryStart) => void;
}) {
    const { actions } = useIntlayer("dashboard-accounts");
    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={
                    <Button
                        aria-label={actions.more({ name }).value}
                        className="text-muted-foreground relative z-10 opacity-0 transition-opacity group-focus-within/row:opacity-100 group-hover/row:opacity-100 focus-visible:opacity-100 data-popup-open:opacity-100 pointer-coarse:opacity-100"
                        size="icon-sm"
                        variant="ghost"
                    />
                }
            >
                <Glyph icon={MoreHorizontalIcon} size={17} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-55" sideOffset={4}>
                <EntryActions entry={entry} onDelete={onDelete} onOpen={onOpen} />
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

function EntryLine({
    entry,
    foreign,
    onDelete,
    onOpen,
    row,
}: {
    entry: AccountEntry;
    foreign: boolean;
    onDelete: () => void;
    onOpen: (start?: EntryStart) => void;
    row: AccountRow;
}) {
    const { ledger } = useDashboard();
    const { detail, list } = useIntlayer("dashboard-accounts");
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const found = entry.categoryId ? ledger.categories.get(entry.categoryId) : undefined;
    const otherName = entry.other ? (ledger.accounts.get(entry.other)?.name ?? "") : "";
    let title: ReactNode = entry.title;
    if (entry.adjustment) {
        title = detail.adjustmentRow;
    } else if (entry.kind === "outbound") {
        title = list.transferTo({ name: otherName });
    } else if (entry.kind === "inbound") {
        title = entry.other ? detail.fromName({ name: otherName }) : detail.transfer;
    }
    let category: ReactNode = entry.kind === "entry" ? detail.category : detail.transfer;
    let dot = entry.kind === "entry" ? "var(--color-app-muted)" : "var(--color-app-worth)";
    if (found) {
        category = found.name;
        dot = found.color;
    } else if (entry.adjustment) {
        category = detail.adjustmentChip;
        dot = "var(--color-app-muted)";
    }
    const converted = entry.main ?? inMain(ledger, entry.value, row.currency).value;
    return (
        <div className="group/row relative flex min-h-14 items-center gap-3 border-b py-2.5">
            <EntryGlyph entry={entry} />
            <div className="min-w-0 flex-1">
                <button
                    className="text-app-body focus-visible:after:outline-app-tint block w-full min-w-0 cursor-pointer text-start font-medium wrap-anywhere outline-none after:absolute after:inset-0 after:content-[''] focus-visible:after:outline-2 focus-visible:after:-outline-offset-2"
                    onClick={() => onOpen()}
                    type="button"
                >
                    {title}
                </button>
                <div className="text-muted-foreground text-app-caption mt-0.5 flex flex-wrap items-center gap-1.5">
                    <span className="font-mono tabular-nums">{date.day(entry.day)}</span>
                    <span aria-hidden>·</span>
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                        <i className="size-1.5 shrink-0 rounded-full" style={{ background: dot }} />
                        <span className="truncate">{category}</span>
                    </span>
                </div>
            </div>
            <div className="max-w-[45%] shrink-0 overflow-x-auto overflow-y-hidden text-right">
                <div
                    className={cn(
                        "text-app-label font-mono font-medium whitespace-nowrap tabular-nums",
                        entry.value > 0 && "text-app-income"
                    )}
                >
                    {money(entry.value, row.currency, "always")}
                </div>
                {foreign ? (
                    <div className="text-muted-foreground text-app-caption font-mono font-normal whitespace-nowrap tabular-nums">
                        {money(converted, ledger.currency, "always")}
                    </div>
                ) : null}
            </div>
            <EntryMenu entry={entry} name={entry.title || detail.transfer.value} onDelete={onDelete} onOpen={onOpen} />
        </div>
    );
}

function AccountEntriesSection({ className, row }: { className?: string; row: AccountRow }) {
    const { ledger } = useDashboard();
    const { detail } = useIntlayer("dashboard-accounts");
    const deleteEntries = useDeleteEntries();
    const [opened, setOpened] = useState<{ id: string; start?: EntryStart } | null>(null);
    const cash = row.kind === "asset" && row.look.icon === "Wallet01";
    const never = row.checkedAt === null;
    const { checkedAt } = row;
    const all = accountEntries(ledger, row.id, "0000-01-01", ledger.today);
    const shown = checkedAt === null ? all.slice(0, 8) : all.filter((entry) => entry.at > checkedAt);
    const foreign = row.currency !== ledger.currency;
    // Since a check, the band's grouped delta: rounding each foreign row first can drift by a cent.
    const net =
        checkedAt === null
            ? roundMoney(
                  shown.reduce((sum, entry) => sum + entry.value, 0),
                  decimalsFor(row.currency)
              ) || 0
            : checkBalances(ledger, row).since;
    const openedRow = opened ? rowOf(ledger, opened.id) : null;
    const remove = (id: string) => {
        setOpened(null);
        deleteEntries([id]);
    };
    const step = (by: 1 | -1) => {
        const stops = shown.filter((entry) => !entry.outside);
        const at = stops.findIndex((entry) => entry.rowId === opened?.id);
        const next = stops[at === -1 ? 0 : at + by];
        if (next) {
            setOpened({ id: next.rowId });
        }
    };
    let title: ReactNode = detail.sinceLastCheck;
    if (never) {
        title = detail.recentActivity;
    } else if (cash) {
        title = detail.cashSinceCount;
    }
    return (
        <Section
            className={className}
            right={
                <Button
                    className={LINK_BUTTON}
                    nativeButton={false}
                    render={<Link search={{ accounts: row.id, span: "all" }} to="/transactions" />}
                    size="sm"
                    variant="ghost"
                >
                    <Glyph icon={Invoice01Icon} className="text-muted-foreground" size={15} />
                    {detail.allTransactions}
                </Button>
            }
            title={title}
        >
            {shown.length === 0 ? (
                <p className="text-muted-foreground text-app-label border-b py-4">{detail.nothingNew}</p>
            ) : (
                <>
                    {shown.map((entry) => (
                        <EntryLine
                            entry={entry}
                            foreign={foreign}
                            key={entry.id}
                            onDelete={() => remove(entry.rowId)}
                            onOpen={(start) => setOpened({ id: entry.rowId, start })}
                            row={row}
                        />
                    ))}
                    <div className="text-app-label flex min-h-12 items-center justify-between gap-3 border-b py-2.5">
                        <span className="font-semibold">{detail.netChange}</span>
                        <span className={cn("font-mono font-semibold whitespace-nowrap tabular-nums", toneOf(net))}>
                            <RollingMoney currency={row.currency} sign="always" value={net} />
                        </span>
                    </div>
                </>
            )}
            <EntrySheet
                onClose={() => setOpened(null)}
                onDelete={(entry) => remove(entry.id)}
                onStep={step}
                row={openedRow}
                start={opened?.start}
            />
        </Section>
    );
}

function HistoryDialog({
    onOpenChange,
    open,
    row,
}: {
    onOpenChange: (open: boolean) => void;
    open: boolean;
    row: AccountRow;
}) {
    const { ledger } = useDashboard();
    const { detail, range: copy } = useIntlayer("dashboard-accounts");
    const { money } = useDisplayFormat();
    const [range, setRange] = useState<WorthRange>("sixMonths");
    const owes = row.kind !== "asset";
    const days = rangeDays(ledger, range);
    const first = days[0] ?? ledger.today;
    const [opening, ...closes] = accountSeries(ledger, row.id, [addDays(first, -1), ...days]);
    const data = [...(opening ? [{ ...opening, day: first }] : []), ...closes].map((point) => ({
        ...point,
        value: owes ? -point.value : point.value,
    }));
    const change = (data.at(-1)?.value ?? 0) - (data[0]?.value ?? 0);
    const amount = money(change, row.currency, "always");
    return (
        <DialogFrame
            className="w-[min(44rem,calc(100%-2rem))]"
            onOpenChange={onOpenChange}
            open={open}
            title={detail.history}
        >
            <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={cn("text-app-label font-medium", toneOf(change))}>
                    {owes ? detail.owed({ amount }) : amount}
                </span>
                <Segments
                    onPick={setRange}
                    options={[
                        { label: copy.month, value: "month" },
                        { label: copy.quarter, value: "quarter" },
                        { label: copy.sixMonths, value: "sixMonths" },
                        { label: copy.year, value: "year" },
                        { label: copy.all, value: "all" },
                    ]}
                    value={range}
                />
            </div>
            <div data-motion="dissolve" key={range}>
                <WorthChart
                    aspectRatio={row.currency === ledger.currency ? DETAIL_CHART : FOREIGN_CHART}
                    color="var(--color-app-worth)"
                    currency={row.currency}
                    data={data}
                    label={detail.history.value}
                    range={range}
                    valueAxis={false}
                />
            </div>
        </DialogFrame>
    );
}

function MonthSection({ className, row }: { className?: string; row: AccountRow }) {
    const { ledger } = useDashboard();
    const { columns, detail } = useIntlayer("dashboard-accounts");
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const { locale } = useLocale();
    const [historyOpen, setHistoryOpen] = useState(false);
    const from = monthStart(ledger.today);
    const period = date.month(ledger.today.slice(0, 7));
    const flows = periodFlows(flowsOf(ledger, row.id), from, ledger.today, row.currency);
    const change = periodChange(ledger, row.id, from);
    return (
        <>
            <Section
                className={className}
                right={
                    <Button className={LINK_BUTTON} onClick={() => setHistoryOpen(true)} size="sm" variant="ghost">
                        <Glyph icon={TransactionHistoryIcon} className="text-muted-foreground" size={15} />
                        {detail.historyLink}
                    </Button>
                }
                title={titled(period, locale)}
            >
                <Line
                    label={detail.cameIn}
                    tone="text-app-income"
                    value={money(flows.cameIn, row.currency, "always")}
                />
                <Line
                    label={detail.wentOut}
                    tone="text-app-spend"
                    value={money(flows.wentOut === 0 ? 0 : -flows.wentOut, row.currency, "always")}
                />
                <Line
                    label={columns.change}
                    strong
                    tone={toneOf(change)}
                    value={money(change, row.currency, "always")}
                />
            </Section>
            <HistoryDialog onOpenChange={setHistoryOpen} open={historyOpen} row={row} />
        </>
    );
}

function ProgressBar({ className, tone, value }: { className?: string; tone: string; value: number }) {
    return (
        <Progress
            className={cn(
                "[&>[data-slot=progress-track]]:bg-app-fill block w-full gap-0 [&_[data-slot=progress-indicator]]:rounded-full [&>[data-slot=progress-track]]:h-1",
                tone,
                className
            )}
            value={Math.max(0, Math.min(100, value))}
        />
    );
}

function CreditLineSection({ className, row }: { className?: string; row: AccountRow }) {
    const { detail } = useIntlayer("dashboard-accounts");
    const limit = row.creditLimit ?? 0;
    if (row.creditLimit === null || limit <= 0) {
        return null;
    }
    const { available, used } = cardCreditUse(row.balance, limit);
    const percent = (used / limit) * 100;
    return (
        <Section className={className} title={detail.creditLine}>
            <div className="border-b py-3">
                <div className="text-app-label flex items-center justify-between gap-3">
                    <span className="text-muted-foreground">{detail.creditUsed}</span>
                    <span className="font-mono font-medium whitespace-nowrap tabular-nums">
                        {detail.creditUsedOf({
                            limit: <RollingMoney currency={row.currency} value={limit} />,
                            used: <RollingMoney currency={row.currency} value={used} />,
                        })}
                    </span>
                </div>
                <ProgressBar
                    className="[&_[data-slot=progress-indicator]]:bg-app-spend mt-2.5"
                    tone=""
                    value={percent}
                />
            </div>
            <Line
                label={detail.available}
                tone={available < 0 ? "text-app-spend" : ""}
                value={<RollingMoney currency={row.currency} value={available} />}
            />
        </Section>
    );
}

function SpendingSection({ className, row }: { className?: string; row: AccountRow }) {
    const { ledger } = useDashboard();
    const { detail } = useIntlayer("dashboard-accounts");
    const { money } = useDisplayFormat();
    const shares = spentByCategoryAfter(ledger, row.id, row.checkedAt);
    const total =
        roundMoney(
            shares.reduce((sum, share) => sum + share.value, 0),
            decimalsFor(row.currency)
        ) || 0;
    return (
        <Section className={className} title={detail.spendingSinceCount}>
            {shares.length === 0 ? (
                <p className="text-muted-foreground text-app-label border-b py-4">{detail.nothingSpent}</p>
            ) : (
                shares.map((share) => (
                    <div
                        className="text-app-label flex min-h-11 items-center justify-between gap-3 border-b py-2.5"
                        key={share.id}
                    >
                        <span className="flex min-w-0 items-center gap-2">
                            <i className="size-2 shrink-0 rounded-full" style={{ background: share.color }} />
                            <span className="min-w-0 wrap-anywhere">{share.name}</span>
                        </span>
                        <span className="shrink-0 font-mono whitespace-nowrap tabular-nums">
                            {money(share.value, row.currency)}
                        </span>
                    </div>
                ))
            )}
            <Line strong label={detail.totalSpent} value={money(total, row.currency)} />
        </Section>
    );
}

function InstallmentsSection({ className, row }: { className?: string; row: AccountRow }) {
    const { ledger } = useDashboard();
    const { actions, list } = useIntlayer("dashboard-accounts");
    const { open } = useAccountFlows();
    const { money } = useDisplayFormat();
    const plans: PlanRow[] = plansOn(ledger, row.id).filter((plan) => plan.left > 0);
    if (plans.length === 0) {
        return null;
    }
    return (
        <Section
            className={className}
            right={
                <Button
                    className={LINK_BUTTON}
                    onClick={() => open({ accountId: row.id, kind: "purchase" })}
                    size="sm"
                    variant="ghost"
                >
                    <Glyph icon={Add01Icon} className="text-muted-foreground" size={15} />
                    {actions.newPurchase}
                </Button>
            }
            title={list.installments}
        >
            <div className="flex flex-col">
                {plans.map((plan) => {
                    const amount = money(plan.left, plan.currency);
                    const [before, after] = list.planLeft({ amount }).value.split(amount);
                    return (
                        <Link
                            className="hover:bg-app-hover rounded-app-sm block border-b px-2 py-3 transition-colors"
                            key={plan.id}
                            params={{ planId: plan.id }}
                            to="/installments/$planId"
                        >
                            <div className="text-app-label flex items-baseline gap-2 font-medium">
                                <span className="min-w-0 truncate">{plan.name || list.planFallback}</span>
                                <span className="ms-auto font-mono whitespace-nowrap tabular-nums">
                                    <span className="text-muted-foreground font-normal">{before}</span>
                                    {amount}
                                    <span className="text-muted-foreground font-normal">{after}</span>
                                </span>
                            </div>
                            <ProgressBar
                                className="[&_[data-slot=progress-indicator]]:bg-app-ink mt-2"
                                tone=""
                                value={Math.min(1, plan.fraction) * 100}
                            />
                            <div className="text-muted-foreground text-app-caption mt-2 flex font-mono tabular-nums">
                                {plan.count} x {money(plan.each, plan.currency)}
                                <span className="ms-auto">{list.planPaid({ count: plan.paidCount })}</span>
                            </div>
                        </Link>
                    );
                })}
            </div>
        </Section>
    );
}

function BankBookSection({ className, row }: { className?: string; row: AccountRow }) {
    const { ledger, overview } = useDashboard();
    const { detail, list } = useIntlayer("dashboard-accounts");
    const currencyName = useCurrencyName();
    const decimals = decimalsFor(row.currency);
    const accounts = accountRows(ledger, overview).filter((account) => account.currency === row.currency);
    const otherSum =
        roundMoney(
            accounts
                .filter((account) => account.kind === "asset" && account.id !== row.id)
                .reduce((sum, account) => sum + account.balance, 0),
            decimals
        ) || 0;
    const cardsSum =
        roundMoney(
            accounts
                .filter((account) => account.kind === "liability")
                .reduce((sum, account) => sum + account.balance, 0),
            decimals
        ) || 0;
    const total = roundMoney(otherSum + row.balance + cardsSum, decimals) || 0;
    return (
        <Section
            className={className}
            right={<span className="text-muted-foreground text-app-caption font-mono font-normal">{row.currency}</span>}
            title={currencyName(row.currency)}
        >
            <Line label={detail.otherAccounts} value={<RollingMoney currency={row.currency} value={otherSum} />} />
            <Line label={row.name} value={<RollingMoney currency={row.currency} value={row.balance} />} />
            <Line
                label={list.cards}
                tone="text-app-spend"
                value={<RollingMoney currency={row.currency} value={cardsSum} />}
            />
            <Line label={detail.bookTotal} strong value={<RollingMoney currency={row.currency} value={total} />} />
        </Section>
    );
}

function CheckLine({ row, withAction = false }: { row: AccountRow; withAction?: boolean }) {
    const { ledger } = useDashboard();
    const { books, detail } = useIntlayer("dashboard-accounts");
    const { open } = useAccountFlows();
    const date = useDateFormat();
    const age = checkedAge(row.checkedAt, ledger);
    const never = age.state === "never";
    const stale = age.state === "stale";
    const needsCheck = stale || never;
    let text: string;
    if (never) {
        text = books.neverChecked.value;
    } else if (age.state === "today") {
        text = books.today.value;
    } else if (age.state === "yesterday") {
        text = books.yesterday.value;
    } else {
        const at = row.checkedAt ?? ledger.now;
        text = date.day(isoDay(at, ledger.offsetAt(at)));
    }
    return (
        <span
            className="inline-flex min-w-0 items-center gap-1.5"
            data-motion="dissolve"
            key={`${needsCheck ? "stale" : "fresh"}-${text}`}
        >
            <span
                className={cn(
                    "text-app-caption inline-flex min-w-0 flex-wrap items-center gap-1.5",
                    needsCheck ? "text-app-warn" : "text-muted-foreground"
                )}
            >
                <Glyph icon={needsCheck ? Clock01Icon : Tick02Icon} className="shrink-0" size={13} />
                <span className={cn(!never && "font-mono tabular-nums")}>{text}</span>
            </span>
            {needsCheck && withAction ? (
                <button
                    className="text-app-tint hover:underline focus-visible:underline"
                    onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        open({ accountId: row.id, kind: "check" });
                    }}
                    type="button"
                >
                    {detail.check}
                </button>
            ) : null}
        </span>
    );
}

function CashBookSection({ className, row }: { className?: string; row: AccountRow }) {
    const { ledger, overview } = useDashboard();
    const { books, detail } = useIntlayer("dashboard-accounts");
    const currencyName = useCurrencyName();
    // People live on their own page, so this book matches the Accounts list.
    const accounts = accountRows(ledger, overview).filter(
        (account) => account.currency === row.currency && account.kind !== "person"
    );
    const total =
        roundMoney(
            accounts.reduce((sum, account) => sum + account.balance, 0),
            decimalsFor(row.currency)
        ) || 0;
    const foreign = row.currency !== ledger.currency;
    const rate = foreign ? (ratesFor(ledger, [row.currency])[0] ?? null) : null;
    const priced = !foreign || (rate !== null && rate.rate > 0);
    return (
        <Section
            className={className}
            right={<span className="text-muted-foreground text-app-caption font-mono font-normal">{row.currency}</span>}
            title={currencyName(row.currency)}
        >
            <div className="flex flex-col">
                {accounts.map((account) => {
                    const current = account.id === row.id;
                    let converted: ReactNode = null;
                    if (foreign) {
                        converted = priced ? (
                            <div className="text-muted-foreground text-app-caption font-mono font-normal whitespace-nowrap tabular-nums">
                                <RollingMoney currency={ledger.currency} value={account.value} />
                            </div>
                        ) : (
                            <div className="text-app-warn text-app-caption whitespace-nowrap">{books.noRate}</div>
                        );
                    }
                    return (
                        <div
                            className={cn(
                                "flex min-w-0 items-center gap-2.5 py-2.5",
                                current ? "bg-app-hover rounded-app-sm -mx-2 px-2" : "border-b"
                            )}
                            key={account.id}
                        >
                            <AccountTile account={account.look} size="lg" />
                            <div className="min-w-0 flex-1">
                                <div className="text-app-body truncate font-[550]" title={account.name}>
                                    {account.name}
                                </div>
                                <CheckLine row={account} withAction />
                            </div>
                            <div className="max-w-[55%] shrink-0 overflow-x-auto overflow-y-hidden text-right">
                                <div
                                    className={cn(
                                        "text-app-label font-mono font-medium whitespace-nowrap tabular-nums",
                                        account.kind === "liability" && "text-app-spend"
                                    )}
                                >
                                    <RollingMoney currency={account.currency} value={account.balance} />
                                </div>
                                {converted}
                            </div>
                        </div>
                    );
                })}
                <Line strong label={detail.bookTotal} value={<RollingMoney currency={row.currency} value={total} />} />
            </div>
        </Section>
    );
}

function InMainSection({ className, row }: { className?: string; row: AccountRow }) {
    const { ledger, overview } = useDashboard();
    const { books, detail } = useIntlayer("dashboard-accounts");
    const numberLocale = useNumberLocale();
    const currencyName = useCurrencyName();
    // People live on their own page, so this book matches the Accounts list.
    const accounts = accountRows(ledger, overview).filter(
        (account) => account.currency === row.currency && account.kind !== "person"
    );
    const rate = ratesFor(ledger, [row.currency])[0] ?? null;
    const priced = rate !== null && rate.rate > 0;
    const total =
        roundMoney(
            accounts.reduce((sum, account) => sum + account.value, 0),
            decimalsFor(ledger.currency)
        ) || 0;
    const noRate = <span className="text-app-warn">{books.noRate}</span>;
    let rateLine: ReactNode = noRate;
    if (priced && rate) {
        rateLine = (
            <span className="font-mono tabular-nums">
                {books.rateLine({
                    amount: rateNumber(rate.rate, numberLocale),
                    from: rate.from,
                    to: rate.to,
                })}
            </span>
        );
    }
    return (
        <Section className={className} title={detail.inCurrency({ currency: currencyName(ledger.currency) })}>
            <Line label={detail.rate} value={rateLine} />
            <Line
                label={row.name}
                value={priced ? <RollingMoney currency={ledger.currency} value={row.value} /> : noRate}
            />
            <Line
                strong
                label={detail.bookTotal}
                value={priced ? <RollingMoney currency={ledger.currency} value={total} /> : noRate}
            />
        </Section>
    );
}

function SpentSection({ className, row }: { className?: string; row: AccountRow }) {
    const { ledger } = useDashboard();
    const { detail } = useIntlayer("dashboard-accounts");
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const { locale } = useLocale();
    const shares = spentByCategory(ledger, row.id, monthStart(ledger.today), ledger.today);
    if (shares.length === 0) {
        return null;
    }
    const month = titled(date.monthShort(ledger.today.slice(0, 7)), locale);
    return (
        <Section
            className={className}
            right={<span className="text-muted-foreground text-app-caption font-mono font-normal">{month}</span>}
            title={detail.spentFrom({ name: row.name })}
        >
            {shares.map((share) => (
                <div
                    className="text-app-label flex min-h-11 items-center justify-between gap-3 border-b py-2.5"
                    key={share.id}
                >
                    <span className="min-w-0 wrap-anywhere">{share.name}</span>
                    <span className="shrink-0 font-mono whitespace-nowrap tabular-nums">
                        {money(share.value, row.currency)}
                    </span>
                </div>
            ))}
        </Section>
    );
}

function StatementSection({ className, row }: { className?: string; row: AccountRow }) {
    const { ledger } = useDashboard();
    const { books, detail } = useIntlayer("dashboard-accounts");
    const { detail: cardDetail } = useIntlayer("dashboard-transactions");
    const date = useDateFormat();
    if (row.statementDay === null || row.paymentDay === null) {
        return null;
    }
    const statement = statementOf(ledger, row);
    if (!statement) {
        return null;
    }
    const cycle = openCycle(row.statementDay, row.paymentDay, ledger.today);
    const progress = Math.max(0, Math.min(100, cycle.progress * 100));
    // Today's label follows the dot but stops short of the Closed and Closes labels at the ends.
    const label = Math.max(22, Math.min(78, progress));
    const { due } = statement;
    const { overdue } = statement;
    return (
        <Section
            className={className}
            right={
                <span className="text-muted-foreground text-app-caption font-mono font-normal">
                    {date.day(cycle.closedOn)}
                </span>
            }
            title={detail.statement}
        >
            {due === null ? (
                <p className="text-muted-foreground text-app-label border-b py-4">{cardDetail.card.noStatement}</p>
            ) : (
                <>
                    {overdue ? (
                        <p className="text-app-warn text-app-caption border-b py-2.5">
                            {detail.overdueSince({ date: date.day(statement.cycle.dueOn) })}
                        </p>
                    ) : null}
                    <Line
                        label={detail.paymentDay}
                        tone={overdue ? "text-app-warn" : ""}
                        value={date.day(statement.cycle.dueOn)}
                    />
                    <Line
                        label={detail.leftToPay}
                        strong
                        tone={overdue ? "text-app-warn" : ""}
                        value={<RollingMoney currency={row.currency} value={due} />}
                    />
                </>
            )}
            <Line label={detail.newCharges} value={<RollingMoney currency={row.currency} value={statement.since} />} />
            <div className="border-b py-3.5">
                <div className="text-muted-foreground text-app-caption relative flex justify-between">
                    <span>{detail.closed}</span>
                    <span className="text-app-ink absolute -translate-x-1/2" style={{ left: `${label}%` }}>
                        {books.today}
                    </span>
                    <span>{detail.closes}</span>
                </div>
                <div className="bg-app-rule relative my-2 h-px w-full">
                    <div className="bg-app-ink absolute inset-y-0 left-0" style={{ width: `${progress}%` }} />
                    <span
                        className="bg-app-ink absolute top-1/2 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full"
                        style={{ left: `${progress}%` }}
                    />
                </div>
                <div className="text-muted-foreground text-app-caption relative flex justify-between font-mono tabular-nums">
                    <span>{date.day(cycle.closedOn)}</span>
                    <span className="text-app-ink absolute -translate-x-1/2" style={{ left: `${label}%` }}>
                        {date.day(ledger.today)}
                    </span>
                    <span>{date.day(cycle.closesOn)}</span>
                </div>
            </div>
        </Section>
    );
}

function PaymentSection({ className, row }: { className?: string; row: AccountRow }) {
    const { ledger } = useDashboard();
    const { detail, list } = useIntlayer("dashboard-accounts");
    const amounts = cardPayAmounts(ledger, row);
    return (
        <Section className={className} title={list.payment}>
            {amounts.statement === null ? null : (
                <Line
                    label={detail.statementBalance}
                    value={<RollingMoney currency={row.currency} value={amounts.statement} />}
                />
            )}
            <Line label={detail.fullBalance} value={<RollingMoney currency={row.currency} value={amounts.full} />} />
        </Section>
    );
}

function LoanSection({ className, row }: { className?: string; row: AccountRow }) {
    const { columns, detail } = useIntlayer("dashboard-accounts");
    const { money } = useDisplayFormat();
    const monthYear = useMonthYear();
    const change = row.balance - row.initialBalance;
    return (
        <Section className={className} title={detail.loan}>
            <Line strong label={detail.balance} value={<RollingMoney currency={row.currency} value={row.balance} />} />
            <Line
                label={
                    <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                        <span>{detail.opening}</span>
                        <span className="text-app-caption font-mono font-normal tabular-nums">
                            {monthYear(row.openedDay)}
                        </span>
                    </span>
                }
                value={money(row.initialBalance, row.currency)}
            />
            <Line
                label={columns.change}
                tone={toneOf(change)}
                value={<RollingMoney currency={row.currency} sign="always" value={change} />}
            />
        </Section>
    );
}

function AccountMenu({ row }: { row: AccountRow }) {
    const { ledger } = useDashboard();
    const { actions, detail } = useIntlayer("dashboard-accounts");
    const { open } = useAccountFlows();
    const { open: openDebt } = useDebtFlows();
    const card = isCard(row);
    const transfer = () =>
        open({
            accountId: row.id,
            kind: "transfer",
            seed: newTransferValues(ledger, row.id, null, Date.now()),
        });
    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={
                    <Button
                        aria-label={actions.more({ name: row.name }).value}
                        className="text-muted-foreground"
                        size="icon"
                        variant="ghost"
                    />
                }
            >
                <Glyph icon={MoreHorizontalIcon} size={18} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52" sideOffset={4}>
                <DropdownMenuItem onClick={transfer}>{actions.transfer}</DropdownMenuItem>
                {card ? (
                    <DropdownMenuItem onClick={() => open({ accountId: row.id, kind: "purchase" })}>
                        {detail.purchase}
                    </DropdownMenuItem>
                ) : null}
                {card ? (
                    <DropdownMenuItem onClick={() => open({ accountId: row.id, kind: "entry" })}>
                        {detail.addEntry}
                    </DropdownMenuItem>
                ) : null}
                {card ? (
                    <DropdownMenuItem onClick={() => open({ accountId: row.id, kind: "scan" })}>
                        {actions.importScreenshot}
                    </DropdownMenuItem>
                ) : null}
                <DropdownMenuItem onClick={() => open({ accountId: row.id, kind: "receipt" })}>
                    {detail.scanReceipt}
                </DropdownMenuItem>
                <DropdownMenuItem render={<Link to="/import" viewTransition={viewTransition("push-left")} />}>
                    {detail.importEntries}
                </DropdownMenuItem>
                {takesPayoffPlan(row) ? (
                    <DropdownMenuItem onClick={() => openDebt({ accountId: row.id, kind: "plan" })}>
                        {actions.payOffBy}
                    </DropdownMenuItem>
                ) : null}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

function DetailHeader({ row }: { row: AccountRow }) {
    const { ledger } = useDashboard();
    const { actions, detail, list } = useIntlayer("dashboard-accounts");
    const { open } = useAccountFlows();
    const heading = useRef<HTMLHeadingElement>(null);
    useMirror([row.id], () => {
        heading.current?.focus({ preventScroll: true });
    });
    const age = checkedAge(row.checkedAt, ledger);
    const needsCheck = age.state === "stale" || age.state === "never";
    const card = isCard(row);
    const primaryVariant = needsCheck ? "outline" : "default";
    const primary = card ? (
        <Button onClick={() => open({ accountId: row.id, kind: "transfer" })} variant={primaryVariant}>
            {detail.payCard}
        </Button>
    ) : (
        <Button onClick={() => open({ accountId: row.id, kind: "entry" })} variant={primaryVariant}>
            {detail.addEntry}
        </Button>
    );
    return (
        <div className="border-b">
            <header className="flex min-h-16 flex-wrap items-center gap-x-2 gap-y-2 py-3">
                <Link
                    className="text-muted-foreground hover:text-app-ink text-app-label rounded-app-xs inline-flex items-center gap-1 transition-colors focus-visible:outline-offset-2"
                    to="/accounts"
                    viewTransition={viewTransition("push-left", { back: true })}
                >
                    <Glyph icon={ArrowLeft02Icon} size={16} />
                    {list.title}
                </Link>
                <div className="ms-1 flex min-w-0 items-center gap-2">
                    <AccountTile account={row.look} size="lg" />
                    <h1
                        className="text-app-title min-w-0 truncate font-semibold outline-none"
                        ref={heading}
                        tabIndex={-1}
                        title={row.name}
                    >
                        {row.name}
                    </h1>
                </div>
                <div className="ms-auto flex items-center gap-1 @[48rem]:gap-1.5">
                    <Button
                        className="hidden @[48rem]:inline-flex"
                        onClick={() =>
                            open({
                                accountId: row.id,
                                kind: "transfer",
                                seed: newTransferValues(ledger, row.id, null, Date.now()),
                            })
                        }
                        variant="ghost"
                    >
                        {actions.transfer}
                    </Button>
                    {card ? (
                        <Button
                            className="hidden @[48rem]:inline-flex"
                            onClick={() => open({ accountId: row.id, kind: "purchase" })}
                            variant="ghost"
                        >
                            {detail.purchase}
                        </Button>
                    ) : null}
                    <AccountMenu row={row} />
                    {primary}
                </div>
            </header>
            <StatusBars />
        </div>
    );
}

function FooterActions({ row }: { row: AccountRow }) {
    const { ledger } = useDashboard();
    const { actions, flows } = useIntlayer("dashboard-accounts");
    const { open } = useAccountFlows();
    const movable = flowsOf(ledger, row.id).length > 0 && moveTargets(ledger.books, row.id).length > 0;
    return (
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t py-4">
            <Button
                className="text-muted-foreground hover:text-app-ink -ms-3"
                onClick={() => open({ accountId: row.id, kind: "edit" })}
                variant="ghost"
            >
                <Glyph icon={PencilEdit01Icon} size={16} />
                {flows.editTitle}
            </Button>
            <div className="flex flex-wrap items-center gap-1">
                {movable ? (
                    <Button
                        className="text-muted-foreground hover:text-app-ink"
                        onClick={() => open({ accountId: row.id, kind: "move" })}
                        variant="ghost"
                    >
                        <Glyph icon={ArrowDataTransferHorizontalIcon} size={16} />
                        {flows.moveTitle}
                    </Button>
                ) : null}
                <Button
                    className="text-muted-foreground hover:text-app-ink"
                    onClick={() => open({ accountId: row.id, kind: "archive" })}
                    variant="ghost"
                >
                    <Glyph icon={Archive02Icon} size={16} />
                    {flows.archive}
                </Button>
                <Button
                    className="text-app-spend hover:text-app-spend"
                    onClick={() => open({ accountId: row.id, kind: "delete" })}
                    variant="ghost"
                >
                    <Glyph icon={Delete02Icon} size={16} />
                    {actions.delete}
                </Button>
            </div>
        </footer>
    );
}

export function AccountDetail({ accountId }: { accountId: string }) {
    const { ledger, overview } = useDashboard();
    const { detail } = useIntlayer("dashboard-accounts");
    const row = accountRows(ledger, overview).find((each) => each.id.toLowerCase() === accountId.toLowerCase());
    if (!row) {
        return (
            <main className="app-page-in min-w-0 px-4 pb-5 sm:px-6">
                <div className="border-b">
                    <div className="flex min-h-16 items-center py-3">
                        <Link
                            className="text-muted-foreground hover:text-app-ink text-app-label inline-flex items-center gap-1"
                            to="/accounts"
                            viewTransition={viewTransition("push-left", { back: true })}
                        >
                            <Glyph icon={ArrowLeft02Icon} size={16} />
                            {detail.back}
                        </Link>
                    </div>
                    <StatusBars />
                </div>
                <p className="text-muted-foreground text-app-label py-6">{detail.notFound}</p>
            </main>
        );
    }
    const card = isCard(row);
    const liability = row.kind === "liability";
    const statement = statementOf(ledger, row);
    const loan = liability && statement === null;
    const cash = row.kind === "asset" && row.look.icon === "Wallet01";
    let leftExtra: ReactNode = null;
    if (card) {
        leftExtra = <CreditLineSection className={ORDER_2} row={row} />;
    } else if (cash) {
        leftExtra = <SpendingSection className={ORDER_4} row={row} />;
    } else if (!liability) {
        leftExtra = <MonthSection className={ORDER_4} row={row} />;
    }
    let right: ReactNode;
    if (loan) {
        right = <LoanSection className={ORDER_2} row={row} />;
    } else if (card) {
        right = (
            <>
                <StatementSection className={ORDER_1} row={row} />
                <PaymentSection className={ORDER_5} row={row} />
            </>
        );
    } else if (cash) {
        right = (
            <>
                <CashBookSection className={ORDER_2} row={row} />
                {row.currency === ledger.currency ? null : <InMainSection className={ORDER_3} row={row} />}
            </>
        );
    } else {
        right = (
            <>
                <BankBookSection className={ORDER_2} row={row} />
                <SpentSection className={ORDER_3} row={row} />
            </>
        );
    }
    return (
        <Toast.Provider position="bottom-center" toastManager={deleteToasts}>
            <DebtFlowsProvider>
                <main className="app-page-in @container flex min-h-dvh min-w-0 flex-col px-4 pb-5 sm:px-6">
                    <DetailHeader row={row} />
                    <BalanceBand row={row} />
                    <BankSaysRow row={row} />
                    <div className="grid min-w-0 flex-1 grid-cols-1 gap-y-7 py-5 @[48rem]:grid-cols-[minmax(0,62fr)_minmax(0,38fr)] @[48rem]:gap-y-0 @[48rem]:py-0">
                        <div className="contents @[48rem]:flex @[48rem]:min-w-0 @[48rem]:flex-col @[48rem]:gap-7 @[48rem]:py-5 @[48rem]:pr-7">
                            <AccountEntriesSection className={card ? ORDER_4 : ORDER_1} row={row} />
                            {leftExtra}
                            <InstallmentsSection className={ORDER_5} row={row} />
                        </div>
                        <div className="contents @[48rem]:flex @[48rem]:min-w-0 @[48rem]:flex-col @[48rem]:gap-7 @[48rem]:border-l @[48rem]:py-5 @[48rem]:pl-7">
                            {right}
                        </div>
                    </div>
                    <FooterActions row={row} />
                </main>
            </DebtFlowsProvider>
        </Toast.Provider>
    );
}
