import Calendar03Icon from "@hugeicons/core-free-icons/Calendar03Icon";
import CreditCardIcon from "@hugeicons/core-free-icons/CreditCardIcon";
import MoreVerticalIcon from "@hugeicons/core-free-icons/MoreVerticalIcon";
import Note01Icon from "@hugeicons/core-free-icons/Note01Icon";
import Undo02Icon from "@hugeicons/core-free-icons/Undo02Icon";
import type { IconSvgElement } from "@hugeicons/react";
import { accountLook } from "@outlayr/money/ledger-log";
import { dayStart, isoDay, wall, wallMidnight } from "@outlayr/money/ledger-zone";
import { useNavigate } from "@tanstack/react-router";
import { AlertDialog } from "panelui-web/alert-dialog";
import { Button } from "panelui-web/button";
import { Menu } from "panelui-web/menu";
import { Table } from "panelui-web/table";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { Empty } from "@/components/dashboard/home/empty";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { AccountTile } from "@/components/ledger/tiles";
import { IconButton } from "@/components/ui/icon-button";
import { MenuContent } from "@/components/ui/menu-content";
import { useDisplayFormat } from "@/lib/ledger-settings";

import { totalsByCurrency } from "./done-totals";
import { CategoryShown, useEntryDay } from "./file-parts";
import { Card, SourceTile } from "./parts";
import { undoable } from "./store";
import type { ImportRecord, ImportSource, ImportStore } from "./store";
import { UndoDialog } from "./undo";

export const HEAD = "h-10 px-3 text-app-caption! leading-4 font-medium first:ps-4 last:pe-4";
export const CELL = "h-[52px] px-3 py-0 align-middle text-app-label! first:ps-4 last:pe-4";
const FIGURE = "dash-figure text-app-body! whitespace-nowrap";
const MS_PER_DAY = 86_400_000;
const RECENT_DAYS = 30;

/** Confirmed entries only: an attempted repair keeps its ids for Undo, whether or not they landed. */
const entryCount = (record: Pick<ImportRecord, "inCount" | "outCount" | "transferIds">) =>
    record.inCount + record.outCount + record.transferIds.length;

export function useRecordDay() {
    const { locale } = useLocale();
    const { ledger } = useDashboard();
    const { offsetAt } = ledger;
    const tag = locale === "en" ? "en-US" : locale;
    const options = {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
    } as const;
    const short = new Intl.DateTimeFormat(tag, options);
    const long = new Intl.DateTimeFormat(tag, {
        ...options,
        hour: "numeric",
        minute: "2-digit",
    });
    const time = new Intl.DateTimeFormat(tag, {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "UTC",
    });
    const at = (instant: number) => wall(instant, offsetAt(instant));
    return {
        long: (instant: number) => long.format(at(instant)),
        short: (instant: number) => short.format(at(instant)),
        time: (instant: number) => time.format(at(instant)),
    };
}

function useAccountNamed() {
    const { ledger } = useDashboard();
    return (id: string) => ledger.books.accounts.find((row) => row.localId === id) ?? null;
}

export function IntoCell({ record }: { record: Pick<ImportRecord, "accountIds"> }) {
    const { home } = useIntlayer("dashboard-import");
    const named = useAccountNamed();
    const [first] = record.accountIds;
    const account = record.accountIds.length === 1 && first ? named(first) : null;
    if (account) {
        return (
            <span className="text-muted-foreground flex min-w-0 items-center gap-2">
                <AccountTile account={accountLook(account)} size="sm" />
                <span className="truncate">{account.name}</span>
                <span className="dash-figure text-app-caption flex-none">{account.currency}</span>
            </span>
        );
    }
    return (
        <span className="text-muted-foreground whitespace-nowrap">
            {record.accountIds.length > 1 ? home.accounts({ count: record.accountIds.length }) : home.noAccount}
        </span>
    );
}

export function netTone(net: number) {
    if (net === 0) {
        return "";
    }
    return net > 0 ? "text-app-income" : "text-app-spend";
}

export function NetFigure({ record }: { record: ImportRecord }) {
    const { money } = useDisplayFormat();
    const { ledger } = useDashboard();
    const entryIds = new Set(record.entryIds);
    const transferIds = new Set(record.transferIds);
    const rows = ledger.books.transactions
        .filter((row) => row.deletedAt === null && entryIds.has(row.localId))
        .map((row) => ({
            amount: row.amount,
            categoryId: row.categoryId ?? null,
            currency: row.currency ?? record.currency,
            income: row.income,
        }));
    for (const row of ledger.books.transfers) {
        if (row.deletedAt !== null || !transferIds.has(row.localId)) {
            continue;
        }
        rows.push(
            { amount: row.fromAmount, categoryId: null, currency: row.fromCurrency, income: false },
            { amount: row.toAmount, categoryId: null, currency: row.toCurrency, income: true }
        );
    }
    const totals = totalsByCurrency(rows);
    const undone = record.undoneAt !== null;
    if (totals.length > 1) {
        return (
            <span className={`${FIGURE} flex flex-col ${undone ? "text-muted-foreground line-through" : ""}`}>
                {totals.map((currency) => (
                    <span className={undone ? "" : netTone(currency.net)} key={currency.currency}>
                        {money(currency.net, currency.currency, "always")}
                    </span>
                ))}
            </span>
        );
    }
    const [only] = totals;
    const net = only?.net ?? record.in - record.out;
    const tone = undone ? "text-muted-foreground line-through" : netTone(net);
    return <span className={`${FIGURE} ${tone}`}>{money(net, only?.currency ?? record.currency, "always")}</span>;
}

export function StatusText({ undone }: { undone: boolean }) {
    const { status } = useIntlayer("dashboard-import");
    return (
        <span className={undone ? "text-muted-foreground whitespace-nowrap" : "whitespace-nowrap"}>
            {undone ? status.undone : status.imported}
        </span>
    );
}

export function useSeeEntries() {
    const navigate = useNavigate();
    return (record: Pick<ImportRecord, "id">, uncategorized = false) => {
        void navigate({
            search: { batch: record.id, span: "all", type: uncategorized ? "uncategorized" : undefined },
            to: "/transactions",
        });
    };
}

function ForgetDialog({
    record,
    store,
    children,
}: {
    record: ImportRecord;
    store: ImportStore;
    children: (ask: () => void) => ReactNode;
}) {
    const { cancel, flow, home } = useIntlayer("dashboard-import");
    const [open, setOpen] = useState(false);
    return (
        <>
            {children(() => setOpen(true))}
            <AlertDialog open={open} onOpenChange={setOpen}>
                <AlertDialog.Content
                    className="app-shell ph-no-capture max-w-[min(448px,calc(100vw-2rem))]! min-w-0!"
                    tone="destructive"
                >
                    <AlertDialog.Title className="wrap-anywhere">{home.forgetTitle}</AlertDialog.Title>
                    <AlertDialog.Description className="text-app-label! leading-5 wrap-anywhere">
                        {home.forgetBody({ file: record.name })}
                    </AlertDialog.Description>
                    <AlertDialog.Footer className="max-sm:flex-col-reverse max-sm:*:min-h-11 max-sm:*:w-full">
                        <AlertDialog.Cancel>{cancel}</AlertDialog.Cancel>
                        <AlertDialog.Action
                            onClick={() => {
                                store.forget(record.id);
                            }}
                        >
                            {flow.remove}
                        </AlertDialog.Action>
                    </AlertDialog.Footer>
                </AlertDialog.Content>
            </AlertDialog>
        </>
    );
}

function RowMenu({ record, store }: { record: ImportRecord; store: ImportStore }) {
    const { home } = useIntlayer("dashboard-import");
    const see = useSeeEntries();
    return (
        <ForgetDialog record={record} store={store}>
            {(ask) => (
                <Menu>
                    <Menu.Trigger
                        render={
                            <IconButton
                                className="ms-auto"
                                icon={MoreVerticalIcon}
                                label={home.importActions.value}
                                size="sm"
                            />
                        }
                    />
                    <MenuContent align="end" className="w-60">
                        {record.undoneAt === null ? (
                            <Menu.Item onClick={() => see(record)}>{home.seeEntries}</Menu.Item>
                        ) : null}
                        <Menu.Item onClick={ask} variant="destructive">
                            {home.forget}
                        </Menu.Item>
                    </MenuContent>
                </Menu>
            )}
        </ForgetDialog>
    );
}

const READ_BY: Record<ImportSource, "readByAi" | "readByDevice" | "readByNotion"> = {
    bluecoins: "readByDevice",
    csv: "readByDevice",
    moneyManager: "readByDevice",
    moneyPro: "readByDevice",
    notion: "readByNotion",
    pdf: "readByAi",
    tuCaja: "readByDevice",
};

function UndoButton({ record, store }: { record: ImportRecord; store: ImportStore }) {
    const { history, undo } = useIntlayer("dashboard-import");
    const standing = store.snapshot().find((row) => row.undoneAt === null) ?? null;
    const latest = undoable(store.snapshot());
    let action: ReactNode = null;
    if (latest?.id === record.id) {
        action = (
            <UndoDialog
                record={record}
                trigger={
                    <Button className="gap-1.5" size="sm" variant="outline">
                        <Glyph icon={Undo02Icon} size={14} />
                        {undo}
                    </Button>
                }
            />
        );
    } else if (standing?.id === record.id) {
        action = (
            <span
                className="text-muted-foreground text-app-caption max-w-[32ch] min-w-0 wrap-anywhere whitespace-normal"
                title={history.undoRepairPending.value}
            >
                {history.undoRepairPending}
            </span>
        );
    }
    return (
        <span className="ms-auto flex items-center gap-1.5">
            {action}
            <RowMenu record={record} store={store} />
        </span>
    );
}

function TimeCell({ record }: { record: ImportRecord }) {
    const day = useRecordDay();
    return (
        <span className="flex flex-col">
            <span className="text-muted-foreground dash-figure leading-4">{day.short(record.at)}</span>
            <span className="text-app-caption text-muted-foreground dash-figure leading-4">{day.time(record.at)}</span>
        </span>
    );
}

export function ImportTable({
    onSelect,
    records,
    selectedId = null,
    store,
}: {
    onSelect?: (id: string) => void;
    records: readonly ImportRecord[];
    selectedId?: string | null;
    store: ImportStore;
}) {
    const { columns, history, status } = useIntlayer("dashboard-import");
    const day = useRecordDay();
    return (
        <>
            <ul className="divide-border divide-y sm:hidden">
                {records.map((record) => (
                    <li
                        className={`flex min-w-0 items-start gap-3 px-4 py-3 ${record.id === selectedId ? "bg-app-tint/10" : ""}`}
                        key={record.id}
                    >
                        <SourceTile size="sm" source={record.source} />
                        <div className="min-w-0 flex-1">
                            <div className="flex min-w-0 items-baseline gap-2">
                                {onSelect ? (
                                    <button
                                        className="text-app-body min-w-0 flex-1 text-start leading-5 font-medium wrap-break-word hover:underline"
                                        aria-pressed={record.id === selectedId}
                                        onClick={() => onSelect(record.id)}
                                        type="button"
                                    >
                                        {record.name}
                                    </button>
                                ) : (
                                    <b className="text-app-body min-w-0 flex-1 leading-5 font-medium wrap-break-word">
                                        {record.name}
                                    </b>
                                )}
                                <span className="dash-figure flex-none">{entryCount(record).toLocaleString()}</span>
                            </div>
                            <div className="text-app-label text-muted-foreground flex flex-wrap items-center gap-x-2">
                                <span className="dash-figure">{day.short(record.at)}</span>
                                <span aria-hidden>·</span>
                                <IntoCell record={record} />
                                <span aria-hidden>·</span>
                                <StatusText undone={record.undoneAt !== null} />
                            </div>
                            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                                <NetFigure record={record} />
                                <UndoButton record={record} store={store} />
                            </div>
                        </div>
                    </li>
                ))}
            </ul>
            <div className="max-sm:hidden">
                <Table containerClassName="overflow-x-auto" density="compact">
                    <Table.Header>
                        <Table.Row className="border-b-0">
                            <Table.Head className={HEAD}>{status.imported}</Table.Head>
                            <Table.Head className={HEAD}>{columns.source}</Table.Head>
                            <Table.Head className={HEAD}>{history.account}</Table.Head>
                            <Table.Head align="end" className={HEAD}>
                                {columns.entries}
                            </Table.Head>
                            <Table.Head align="end" className={HEAD}>
                                {columns.net}
                            </Table.Head>
                            <Table.Head className={HEAD}>{columns.status}</Table.Head>
                            <Table.Head className={`${HEAD} ${onSelect ? "@5xl:hidden" : ""}`} />
                        </Table.Row>
                    </Table.Header>
                    <Table.Body>
                        {records.map((record) => (
                            <Table.Row
                                className={record.id === selectedId ? "bg-app-tint/10" : undefined}
                                key={record.id}
                            >
                                <Table.Cell className={CELL}>
                                    <TimeCell record={record} />
                                </Table.Cell>
                                <Table.Cell className={CELL}>
                                    <span className="flex min-w-0 items-center gap-2.5 font-medium">
                                        <SourceTile size="sm" source={record.source} />
                                        {onSelect ? (
                                            <button
                                                className="max-w-40 min-w-0 text-start wrap-anywhere whitespace-normal hover:underline"
                                                aria-pressed={record.id === selectedId}
                                                onClick={() => onSelect(record.id)}
                                                type="button"
                                            >
                                                {record.name}
                                            </button>
                                        ) : (
                                            <span className="max-w-56 truncate">{record.name}</span>
                                        )}
                                    </span>
                                </Table.Cell>
                                <Table.Cell className={CELL}>
                                    <IntoCell record={record} />
                                </Table.Cell>
                                <Table.Cell align="end" className={`${CELL} ${FIGURE}`}>
                                    {entryCount(record).toLocaleString()}
                                </Table.Cell>
                                <Table.Cell align="end" className={CELL}>
                                    <NetFigure record={record} />
                                </Table.Cell>
                                <Table.Cell className={`${CELL} text-muted-foreground`}>
                                    <StatusText undone={record.undoneAt !== null} />
                                </Table.Cell>
                                <Table.Cell align="end" className={`${CELL} w-0 ${onSelect ? "@5xl:hidden" : ""}`}>
                                    <UndoButton record={record} store={store} />
                                </Table.Cell>
                            </Table.Row>
                        ))}
                    </Table.Body>
                </Table>
            </div>
        </>
    );
}

function DetailLine({ children, label, plain = false }: { children: ReactNode; label: ReactNode; plain?: boolean }) {
    return (
        <div className="text-app-label flex min-h-9 items-center gap-3 border-b px-4 last:border-0">
            <span className="text-muted-foreground min-w-0 flex-1 wrap-break-word">{label}</span>
            <span className={`${plain ? "" : "dash-figure "}max-w-52 min-w-0 text-end wrap-break-word`}>
                {children}
            </span>
        </div>
    );
}

function RecordDetail({ record, store }: { record: ImportRecord; store: ImportStore }) {
    const { columns, flow, history, home, review } = useIntlayer("dashboard-import");
    const { money } = useDisplayFormat();
    const { ledger } = useDashboard();
    const day = useEntryDay();
    const recordDay = useRecordDay();
    const see = useSeeEntries();
    const ids = new Set(record.entryIds);
    const entries = ledger.books.transactions
        .filter((row) => row.deletedAt === null && ids.has(row.localId))
        .toSorted((left, right) => right.date - left.date)
        .slice(0, 4);
    const canUndo = record.undoneAt === null && undoable(store.snapshot())?.id === record.id;
    return (
        <Card
            title={
                <span className="flex min-w-0 flex-wrap items-center gap-2">
                    <IntoCell record={record} />
                    <span aria-hidden className="text-muted-foreground">
                        ·
                    </span>
                    <span className="dash-figure text-muted-foreground flex-none">{recordDay.short(record.at)}</span>
                </span>
            }
        >
            <DetailLine label={columns.source} plain>
                {record.name}
            </DetailLine>
            <DetailLine label={history.readBy} plain>
                {history[READ_BY[record.source]]}
            </DetailLine>
            <DetailLine label={history.entries}>{entryCount(record).toLocaleString()}</DetailLine>
            <DetailLine label={home.duplicatesSkipped}>{record.duplicates.toLocaleString()}</DetailLine>
            <DetailLine label={review.currency}>{record.currency}</DetailLine>
            <DetailLine label={flow.netChange}>
                <NetFigure record={record} />
            </DetailLine>
            <div className="flex flex-wrap gap-2 border-t px-4 py-3">
                {record.undoneAt === null ? (
                    <Button onClick={() => see(record)} size="sm" variant="outline">
                        {home.seeEntries}
                    </Button>
                ) : null}
                {canUndo ? (
                    <UndoDialog
                        record={record}
                        trigger={
                            <Button className="gap-1.5" size="sm" variant="outline">
                                <Glyph icon={Undo02Icon} size={14} />
                                {home.undoImport}
                            </Button>
                        }
                    />
                ) : null}
                <ForgetDialog key={record.id} record={record} store={store}>
                    {(ask) => (
                        <Button className="ms-auto" onClick={ask} size="sm" variant="ghost">
                            {home.forget}
                        </Button>
                    )}
                </ForgetDialog>
            </div>
            {record.repairPending ? (
                <p className="text-muted-foreground text-app-label border-t px-4 py-3 leading-5">
                    {history.undoRepairPending}
                </p>
            ) : null}
            {entries.length > 0 ? (
                <div className="border-t">
                    <h3 className="text-app-label border-b px-4 py-2 font-medium">{history.entries}</h3>
                    <ul className="divide-border divide-y">
                        {entries.map((row) => (
                            <li className="flex min-w-0 items-baseline gap-2 px-4 py-2" key={row.localId}>
                                <span className="min-w-0 flex-1">
                                    <b className="text-app-body block font-medium wrap-break-word">{row.note || "–"}</b>
                                    <small className="text-app-caption text-muted-foreground flex flex-wrap items-center gap-x-1.5">
                                        <CategoryShown id={row.categoryId} />
                                        <span aria-hidden>·</span>
                                        <span className="dash-figure">{day(row.date)}</span>
                                    </small>
                                </span>
                                <span
                                    className={`dash-figure flex-none whitespace-nowrap ${row.income ? "text-app-income" : "text-app-spend"}`}
                                >
                                    {money(
                                        row.income ? row.amount : -row.amount,
                                        row.currency ?? record.currency,
                                        "always"
                                    )}
                                </span>
                            </li>
                        ))}
                    </ul>
                </div>
            ) : null}
        </Card>
    );
}

type Span = "30" | "all" | "year";

interface Filters {
    account: string | null;
    source: ImportSource | null;
    span: Span;
}

const SOURCES: readonly ImportSource[] = ["csv", "pdf", "notion", "moneyManager", "tuCaja", "bluecoins", "moneyPro"];

function FilterChip({
    active,
    children,
    icon,
    options,
}: {
    active: boolean;
    children: ReactNode;
    icon: IconSvgElement;
    options: readonly { label: ReactNode; on: boolean; pick: () => void; value: string }[];
}) {
    return (
        <Menu>
            <Menu.Trigger
                render={
                    <Button
                        className={`rounded-app-sm h-8 gap-1.5 px-3 ${active ? "border-primary/40 bg-primary/8" : ""}`}
                        size="sm"
                        variant="outline"
                    />
                }
            >
                <Glyph className="text-muted-foreground" icon={icon} size={14} />
                {children}
            </Menu.Trigger>
            <MenuContent className="max-h-80 w-60 overflow-y-auto">
                {options.map((option) => (
                    <Menu.CheckboxItem checked={option.on} key={option.value} onCheckedChange={option.pick}>
                        {option.label}
                    </Menu.CheckboxItem>
                ))}
            </MenuContent>
        </Menu>
    );
}

/** History keeps its filters in the tab's own state; only `tab` lives in the URL. */
export function HistoryView({ records, store }: { records: readonly ImportRecord[]; store: ImportStore }) {
    const { flow, history, sources } = useIntlayer("dashboard-import");
    const named = useAccountNamed();
    const [filters, setFilters] = useState<Filters>({ account: null, source: null, span: "all" });
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const { ledger } = useDashboard();
    const nowDay = isoDay(ledger.now, ledger.offsetAt(ledger.now));
    const yearStart = dayStart(wallMidnight(`${nowDay.slice(0, 4)}-01-01`), ledger.offsetAt);
    const shown = records.filter(
        (record) =>
            (filters.source === null || record.source === filters.source) &&
            (filters.account === null || record.accountIds.includes(filters.account)) &&
            (filters.span === "all" ||
                record.at >= (filters.span === "year" ? yearStart : ledger.now - RECENT_DAYS * MS_PER_DAY))
    );
    const sourceName: Record<ImportSource, ReactNode> = {
        bluecoins: sources.bluecoins,
        csv: sources.csv,
        moneyManager: sources.moneyManager,
        moneyPro: sources.moneyPro,
        notion: sources.notion,
        pdf: sources.pdf,
        tuCaja: sources.tuCaja,
    };
    const accountIds = [...new Set(records.flatMap((record) => record.accountIds))];
    const set = (change: Partial<Filters>) => setFilters((current) => ({ ...current, ...change }));
    const spans: readonly [Span, ReactNode][] = [
        ["all", history.anyTime],
        ["30", history.last30],
        ["year", history.thisYear],
    ];
    const entries = shown.reduce((sum, record) => sum + (record.undoneAt === null ? entryCount(record) : 0), 0);
    const active = shown.find((record) => record.id === selectedId) ?? shown[0] ?? null;
    const clear = () => setFilters({ account: null, source: null, span: "all" });
    return (
        <div className="mt-4 flex flex-1 flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
                <FilterChip
                    active={filters.source !== null}
                    icon={Note01Icon}
                    options={[
                        {
                            label: history.allSources,
                            on: filters.source === null,
                            pick: () => set({ source: null }),
                            value: "all",
                        },
                        ...SOURCES.filter((source) => records.some((record) => record.source === source)).map(
                            (source) => ({
                                label: sourceName[source],
                                on: filters.source === source,
                                pick: () => set({ source }),
                                value: source,
                            })
                        ),
                    ]}
                >
                    {filters.source === null ? history.source : sourceName[filters.source]}
                </FilterChip>
                <FilterChip
                    active={filters.account !== null}
                    icon={CreditCardIcon}
                    options={[
                        {
                            label: history.allAccounts,
                            on: filters.account === null,
                            pick: () => set({ account: null }),
                            value: "all",
                        },
                        ...accountIds.map((id) => ({
                            label: named(id)?.name ?? id,
                            on: filters.account === id,
                            pick: () => set({ account: id }),
                            value: id,
                        })),
                    ]}
                >
                    {filters.account === null ? history.account : (named(filters.account)?.name ?? history.account)}
                </FilterChip>
                <FilterChip
                    active={filters.span !== "all"}
                    icon={Calendar03Icon}
                    options={spans.map(([span, label]) => ({
                        label,
                        on: filters.span === span,
                        pick: () => set({ span }),
                        value: span,
                    }))}
                >
                    {filters.span === "all" ? history.date : spans.find(([span]) => span === filters.span)?.[1]}
                </FilterChip>
                <span className="text-muted-foreground text-app-label dash-figure ms-auto px-1">
                    {flow.historyImports({ count: shown.length })}, {flow.historyEntries({ count: entries })}
                </span>
            </div>
            {shown.length === 0 ? (
                <Card
                    className="flex-1"
                    footer={
                        <>
                            <span className="text-muted-foreground">{history.onlyLast}</span>
                            <span className="text-muted-foreground">{flow.filesStay}</span>
                        </>
                    }
                >
                    <Empty
                        action={
                            <Button onClick={clear} size="sm" variant="outline">
                                {flow.clear}
                            </Button>
                        }
                        body={history.noMatch}
                        kind="panel"
                        title={history.noMatch}
                    />
                </Card>
            ) : (
                <div className="grid min-w-0 flex-1 items-start gap-4 @5xl:grid-cols-[minmax(0,1fr)_320px]">
                    <Card
                        className="min-w-0"
                        footer={
                            <>
                                <span className="text-muted-foreground">{history.onlyLast}</span>
                                <span className="text-muted-foreground">{flow.filesStay}</span>
                            </>
                        }
                    >
                        <ImportTable
                            key={`${filters.source}-${filters.account}-${filters.span}`}
                            onSelect={setSelectedId}
                            records={shown}
                            selectedId={active?.id ?? null}
                            store={store}
                        />
                    </Card>
                    {active ? <RecordDetail record={active} store={store} /> : null}
                </div>
            )}
        </div>
    );
}
