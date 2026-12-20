import MoreHorizontalIcon from "@hugeicons/core-free-icons/MoreHorizontalIcon";
import { wall } from "@outlayr/money/ledger-zone";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { ROW_WRAP } from "@/components/dashboard/recurring/row-style";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { cn } from "@/lib/utils";

import { useRowsEnter } from "../use-rows-enter";
import { ImportConfirm } from "./dialogs";
import { totalsByCurrency } from "./done-totals";
import { CategoryShown } from "./file-parts";
import { SourceTile } from "./parts";
import { IMPORT_ROW, importRowStyle } from "./row-motion";
import { undoable } from "./store";
import type { ImportRecord, ImportSource, ImportStore } from "./store";
import { UndoDialog } from "./undo";

export const DANGER_ITEM =
    "text-app-danger-text! data-highlighted:bg-app-highlight-spend data-highlighted:text-app-danger-text!";

export const MS_PER_DAY = 86_400_000;
export const RECENT_DAYS = 30;

/** Confirmed entries only: an attempted repair keeps its ids for Undo, whether or not they landed. */
export const entryCount = (record: Pick<ImportRecord, "inCount" | "outCount" | "transferIds">) =>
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
    const date = new Intl.DateTimeFormat(tag, { ...options, year: "numeric" });
    const time = new Intl.DateTimeFormat(tag, {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "UTC",
    });
    const at = (instant: number) => wall(instant, offsetAt(instant));
    return {
        date: (instant: number) => date.format(at(instant)),
        long: (instant: number) => long.format(at(instant)),
        short: (instant: number) => short.format(at(instant)),
        time: (instant: number) => time.format(at(instant)),
    };
}

function useAccountNamed() {
    const { ledger } = useDashboard();
    return (id: string) => ledger.books.accounts.find((row) => row.localId === id) ?? null;
}

export function useRecordAccount() {
    const { home } = useIntlayer("dashboard-import");
    const named = useAccountNamed();
    return (record: Pick<ImportRecord, "accountIds">) => {
        const [first] = record.accountIds;
        if (record.accountIds.length === 1 && first) {
            const account = named(first);
            if (account) {
                return account.name;
            }
        }
        if (record.accountIds.length > 1) {
            return String(home.accounts({ count: record.accountIds.length }));
        }
        return home.noAccount.value;
    };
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

function IntoCell({ record }: { record: Pick<ImportRecord, "accountIds"> }) {
    const label = useRecordAccount();
    return <span className="text-app-ink min-w-0 truncate">{label(record)}</span>;
}

export function netTone(net: number) {
    if (net === 0) {
        return "";
    }
    return net > 0 ? "text-app-income" : "text-app-danger-text";
}

export function NetFigure({ record, className }: { record: ImportRecord; className?: string }) {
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
            <span
                className={cn(
                    "dash-figure text-app-body flex flex-col text-end whitespace-nowrap",
                    undone ? "text-muted-foreground" : "",
                    className
                )}
            >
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
    const tone = undone ? "text-muted-foreground" : netTone(net);
    return (
        <span className={cn("dash-figure text-app-body whitespace-nowrap", tone, className)}>
            {money(net, only?.currency ?? record.currency, "always")}
        </span>
    );
}

export function StatusText({ undone, className }: { undone: boolean; className?: string }) {
    const { status } = useIntlayer("dashboard-import");
    return (
        <span
            className={cn(
                "whitespace-nowrap motion-safe:animate-[app-dissolve-in_var(--duration-app-press)_var(--ease-app-dissolve)_both]",
                undone ? "text-muted-foreground" : "text-app-ink",
                className
            )}
            key={undone ? "undone" : "imported"}
        >
            {undone ? status.undone : status.imported}
        </span>
    );
}

/** A finished import as a line: source, name and destination on the left, net and day on the right. */
export function RecordLine({
    className,
    onClick,
    record,
}: {
    className?: string;
    onClick?: () => void;
    record: ImportRecord;
}) {
    const { flow } = useIntlayer("dashboard-import");
    const day = useRecordDay();
    const account = useRecordAccount();
    const detail = `${account(record)} · ${String(flow.historyEntries({ count: entryCount(record) }))}`;
    const undone = record.undoneAt !== null;
    const body = (
        <>
            <SourceTile size="xs" source={record.source} />
            <span className="min-w-0 flex-1">
                <b className="text-app-body text-app-ink block truncate font-medium">{record.name}</b>
                <small className="text-muted-foreground text-app-label block truncate">{detail}</small>
            </span>
            <span className="flex flex-none flex-col items-end gap-0.5">
                <NetFigure record={record} />
                <small className="text-muted-foreground dash-figure text-app-caption block">
                    {day.short(record.at)}
                </small>
            </span>
        </>
    );
    if (onClick) {
        return (
            <button
                className={cn(
                    "hover:bg-app-hover focus-visible:ring-app-tint/60 flex min-h-14 w-full min-w-0 items-center gap-3 px-1 py-2.5 text-start transition-[background-color,color,opacity] duration-(--duration-app-dissolve) outline-none focus-visible:ring-2 focus-visible:ring-inset sm:px-2",
                    undone && "opacity-60",
                    className
                )}
                data-import-row={record.id}
                onClick={onClick}
                type="button"
            >
                {body}
            </button>
        );
    }
    return (
        <div
            className={cn(
                "flex min-h-14 min-w-0 items-center gap-3 px-1 py-2.5 transition-opacity duration-(--duration-app-dissolve) sm:px-2",
                undone && "opacity-60",
                className
            )}
        >
            {body}
        </div>
    );
}

export function ForgetDialog({
    onClose,
    onForgotten,
    open,
    record,
    store,
}: {
    onClose: () => void;
    onForgotten?: () => void;
    open: boolean;
    record: ImportRecord;
    store: ImportStore;
}) {
    const { cancel, home } = useIntlayer("dashboard-import");
    return (
        <ImportConfirm
            cancelLabel={cancel}
            confirmLabel={home.forget}
            description={String(home.forgetBody({ file: record.name }))}
            onClose={onClose}
            onConfirm={() => {
                store.forget(record.id);
                onClose();
                onForgotten?.();
            }}
            open={open}
            title={home.forgetTitle}
        />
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

function DetailRow({ children, label, mono = false }: { children: ReactNode; label: ReactNode; mono?: boolean }) {
    return (
        <div className="text-app-label border-app-rule flex min-h-11 items-center gap-3 border-b py-2 last:border-0">
            <span className="text-muted-foreground min-w-0 flex-1">{label}</span>
            <span
                className={cn(
                    "ms-auto max-w-[62%] min-w-0 text-end wrap-anywhere",
                    mono ? "dash-figure whitespace-nowrap" : "text-app-ink"
                )}
            >
                {children}
            </span>
        </div>
    );
}

/** The record detail shown beside the list on desktop and in a Drawer on phones. */
export function HistoryDetail({
    onForget,
    record,
    store,
}: {
    onForget?: () => void;
    record: ImportRecord;
    store: ImportStore;
}) {
    const { columns, flow, history, home, review } = useIntlayer("dashboard-import");
    const { money } = useDisplayFormat();
    const { ledger } = useDashboard();
    const day = useRecordDay();
    const recordDay = day;
    const account = useRecordAccount();
    const see = useSeeEntries();
    const rowsEnter = useRowsEnter();
    const [forgetOpen, setForgetOpen] = useState(false);
    const ids = new Set(record.entryIds);
    const entries = ledger.books.transactions
        .filter((row) => row.deletedAt === null && ids.has(row.localId))
        .toSorted((left, right) => right.date - left.date)
        .slice(0, 4);
    const undone = record.undoneAt !== null;
    const canUndo = !undone && undoable(store.snapshot())?.id === record.id;
    const count = entryCount(record);
    const accountName = account(record);
    const hasOneAccount = record.accountIds.length === 1;
    const removedText =
        hasOneAccount && record.accountIds[0] !== undefined
            ? String(history.undoneRemoved({ account: accountName }))
            : history.undoneRemovedPlain.value;
    return (
        <>
            <div className="flex min-w-0 items-center justify-between gap-2">
                <h2 className="text-app-title text-app-ink min-w-0 leading-6 font-semibold wrap-anywhere">
                    {record.name}
                </h2>
                <DropdownMenu>
                    <DropdownMenuTrigger
                        render={
                            <Button
                                aria-label={home.importActions.value}
                                className="text-muted-foreground hover:text-app-ink -me-1 flex-none max-sm:size-11"
                                size="icon-sm"
                                type="button"
                                variant="ghost"
                            />
                        }
                    >
                        <Glyph icon={MoreHorizontalIcon} size={18} />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" alignOffset={-4} className="w-44 transition-none" sideOffset={4}>
                        <DropdownMenuItem
                            className={cn(DANGER_ITEM, "max-sm:min-h-11")}
                            onClick={() => setForgetOpen(true)}
                            variant="destructive"
                        >
                            {home.forget}
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>
            <div className="mt-2">
                <DetailRow label={columns.status}>
                    <StatusText undone={undone} />
                </DetailRow>
                <DetailRow label={history.date} mono>
                    {recordDay.date(record.at)}
                </DetailRow>
                <DetailRow label={history.account}>
                    <IntoCell record={record} />
                </DetailRow>
                {undone ? null : (
                    <>
                        <DetailRow label={history.entries} mono>
                            {count.toLocaleString()}
                        </DetailRow>
                        <DetailRow label={review.currency} mono>
                            {record.currency}
                        </DetailRow>
                    </>
                )}
                <DetailRow label={history.readBy}>{history[READ_BY[record.source]]}</DetailRow>
                <DetailRow label={home.duplicatesSkipped} mono>
                    {record.duplicates.toLocaleString()}
                </DetailRow>
                {undone ? null : (
                    <DetailRow label={flow.netChange}>
                        <NetFigure className="justify-end" record={record} />
                    </DetailRow>
                )}
            </div>
            {undone ? (
                <div className="mt-3 text-start">
                    <b className="text-app-body text-app-ink block font-medium">{history.importUndone}</b>
                    <span className="text-app-label text-muted-foreground mt-0.5 block leading-5">{removedText}</span>
                </div>
            ) : (
                <>
                    {entries.length > 0 ? (
                        <div className="mt-4">
                            <h3 className="text-app-body text-app-ink font-semibold">{history.latestEntries}</h3>
                            <ul
                                className="border-app-rule divide-app-rule group/rows mt-2 divide-y border-b"
                                {...rowsEnter}
                            >
                                {entries.map((row, index) => (
                                    <li
                                        className={cn(ROW_WRAP, IMPORT_ROW, "flex min-w-0 items-baseline gap-2 py-2.5")}
                                        key={row.localId}
                                        style={importRowStyle(index)}
                                    >
                                        <span className="min-w-0 flex-1">
                                            <b className="text-app-body text-app-ink block font-medium wrap-break-word">
                                                {row.note || "–"}
                                            </b>
                                            <small className="text-app-caption text-muted-foreground flex flex-wrap items-center gap-x-1.5">
                                                <CategoryShown id={row.categoryId} />
                                                <span aria-hidden>·</span>
                                                <span className="dash-figure">{day.short(row.date)}</span>
                                            </small>
                                        </span>
                                        <span
                                            className={cn(
                                                "dash-figure text-app-body flex-none whitespace-nowrap",
                                                row.income ? "text-app-income" : "text-app-danger-text"
                                            )}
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
                    <div className="border-app-rule mt-4 flex items-center justify-between gap-3 border-t pt-3">
                        {canUndo ? (
                            <UndoDialog
                                record={record}
                                trigger={
                                    <Button
                                        className="text-app-danger-text hover:text-app-danger-text hover:bg-app-fill -ms-1 px-2 max-sm:min-h-11"
                                        size="sm"
                                        type="button"
                                        variant="ghost"
                                    >
                                        {home.undoImport}
                                    </Button>
                                }
                            />
                        ) : (
                            <span className="text-muted-foreground text-app-label max-w-[30ch] leading-4.5 wrap-anywhere">
                                {record.repairPending ? history.undoRepairPending : history.onlyLast}
                            </span>
                        )}
                        <Button
                            className="flex-none max-sm:min-h-11"
                            onClick={() => see(record)}
                            size="sm"
                            type="button"
                            variant="outline"
                        >
                            {String(history.seeEntries({ count }))}
                        </Button>
                    </div>
                </>
            )}
            <ForgetDialog
                onClose={() => setForgetOpen(false)}
                onForgotten={onForget}
                open={forgetOpen}
                record={record}
                store={store}
            />
        </>
    );
}
