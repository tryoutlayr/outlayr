import MoreHorizontalIcon from "@hugeicons/core-free-icons/MoreHorizontalIcon";
import { dayStart, isoDay, wallMidnight } from "@outlayr/money/ledger-zone";
import { useEventListener } from "@outlayr/shared/lifecycle";
import { useState } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { ROW_HEAD, ROW_WRAP } from "@/components/dashboard/recurring/row-style";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { flowInside } from "@/components/ui/flow-motion";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { cn } from "@/lib/utils";

import { useRowsEnter } from "../use-rows-enter";
import { usePhoneDialog } from "./dialogs";
import {
    DANGER_ITEM,
    ForgetDialog,
    HistoryDetail,
    MS_PER_DAY,
    NetFigure,
    RECENT_DAYS,
    RecordLine,
    StatusText,
    entryCount,
    useRecordAccount,
    useRecordDay,
    useSeeEntries,
} from "./history-detail";
import { SourceTile } from "./parts";
import { IMPORT_ROW, importRowStyle } from "./row-motion";
import type { ImportRecord, ImportSource, ImportStore } from "./store";

const GRID =
    "grid-cols-[minmax(0,1.75fr)_minmax(0,.72fr)_minmax(0,.9fr)_minmax(0,.55fr)_minmax(0,.9fr)_minmax(0,.8fr)_28px]";

type Span = "30" | "all" | "year";

interface Filters {
    account: string | null;
    source: ImportSource | null;
    span: Span;
}

const SOURCES: readonly ImportSource[] = [
    "csv",
    "pdf",
    "notion",
    "moneyManager",
    "tuCaja",
    "churupitos",
    "bluecoins",
    "moneyPro",
];

const EMPTY_FILTERS: Filters = { account: null, source: null, span: "all" };

const rowOf = (id: string) => {
    const nodes = [...document.querySelectorAll<HTMLElement>(`[data-import-row="${CSS.escape(id)}"]`)];
    return nodes.find((node) => node.getClientRects().length > 0) ?? null;
};

const sourceOf = (value: string): ImportSource | null => SOURCES.find((source) => source === value) ?? null;

function FilterSelect({
    label,
    onPick,
    options,
    value,
}: {
    label: string;
    onPick: (value: string) => void;
    options: readonly { label: string; value: string }[];
    value: string;
}) {
    const phone = usePhoneDialog();
    const picked = options.find((option) => option.value === value);
    const shown = value === "all" && phone ? label : (picked?.label ?? label);
    return (
        <Select
            onValueChange={(next: string | null) => {
                if (next !== null) {
                    onPick(next);
                }
            }}
            value={value}
        >
            <SelectTrigger
                aria-label={label}
                className="text-app-label rounded-app-sm h-9 w-auto min-w-0 gap-2 px-3 max-sm:h-11!"
            >
                <span className="truncate">{shown}</span>
            </SelectTrigger>
            <SelectContent className="w-(--anchor-width) min-w-40">
                {options.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                        {option.label}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}

function RowMenu({ record, store }: { record: ImportRecord; store: ImportStore }) {
    const { home } = useIntlayer("dashboard-import");
    const see = useSeeEntries();
    const [forgetOpen, setForgetOpen] = useState(false);
    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger
                    render={
                        <Button
                            aria-label={home.importActions.value}
                            className="text-muted-foreground hover:text-app-ink"
                            size="icon-sm"
                            type="button"
                            variant="ghost"
                        />
                    }
                >
                    <Glyph icon={MoreHorizontalIcon} size={18} />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" alignOffset={-4} className="w-44 transition-none" sideOffset={4}>
                    {record.undoneAt === null ? (
                        <DropdownMenuItem onClick={() => see(record)}>{home.seeEntries}</DropdownMenuItem>
                    ) : null}
                    <DropdownMenuItem className={DANGER_ITEM} onClick={() => setForgetOpen(true)} variant="destructive">
                        {home.forget}
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            <ForgetDialog onClose={() => setForgetOpen(false)} open={forgetOpen} record={record} store={store} />
        </>
    );
}

function DesktopHead() {
    const { columns, history } = useIntlayer("dashboard-import");
    return (
        <div
            className={cn(
                "text-app-label text-muted-foreground border-app-rule grid h-10 items-center gap-3 border-b px-3 font-medium",
                GRID
            )}
            data-flow-group
        >
            <span>{columns.source}</span>
            <span>{history.date}</span>
            <span>{columns.into}</span>
            <span className="text-end">{columns.entries}</span>
            <span className="text-end">{columns.net}</span>
            <span className="text-end">{columns.status}</span>
            <span />
        </div>
    );
}

function DesktopRows({
    onSelect,
    records,
    selectedId,
    store,
}: {
    onSelect: (id: string) => void;
    records: readonly ImportRecord[];
    selectedId: string | null;
    store: ImportStore;
}) {
    const day = useRecordDay();
    const account = useRecordAccount();
    const rowsEnter = useRowsEnter();
    return (
        <div className="group/rows min-w-0" data-flow-group {...rowsEnter}>
            {records.map((record, index) => {
                const selected = record.id === selectedId;
                return (
                    <div
                        className={cn(
                            ROW_WRAP,
                            ROW_HEAD,
                            GRID,
                            IMPORT_ROW,
                            "grid min-h-[52px] min-w-0 items-center gap-3 px-3 py-0",
                            record.undoneAt !== null && "opacity-60"
                        )}
                        data-lit={selected || undefined}
                        data-flow-group
                        data-row-head
                        key={record.id}
                        style={importRowStyle(index)}
                    >
                        <span className="flex min-w-0 items-center gap-2.5">
                            <SourceTile size="xs" source={record.source} />
                            <button
                                className="text-app-body text-app-ink min-w-0 truncate text-start font-medium outline-none after:absolute after:inset-0"
                                data-import-row={record.id}
                                data-row-main
                                onClick={() => onSelect(record.id)}
                                type="button"
                            >
                                {record.name}
                            </button>
                        </span>
                        <span className="dash-figure text-muted-foreground text-app-label truncate">
                            {day.short(record.at)}
                        </span>
                        <span className="text-app-label min-w-0 truncate">{account(record)}</span>
                        <span className="dash-figure text-app-label text-end">
                            {entryCount(record).toLocaleString()}
                        </span>
                        <span className="flex justify-end text-end">
                            <NetFigure record={record} />
                        </span>
                        <span className="flex justify-end text-end">
                            <StatusText undone={record.undoneAt !== null} />
                        </span>
                        <span className="relative z-30 flex justify-end">
                            <RowMenu record={record} store={store} />
                        </span>
                    </div>
                );
            })}
        </div>
    );
}

/** History keeps its filters in the tab's own state; only `tab` lives in the URL. */
export function HistoryView({ records, store }: { records: readonly ImportRecord[]; store: ImportStore }) {
    const { history, sources } = useIntlayer("dashboard-import");
    const { ledger } = useDashboard();
    const phone = usePhoneDialog();
    const rowsEnter = useRowsEnter();
    const named = (id: string) => ledger.books.accounts.find((row) => row.localId === id)?.name ?? id;
    const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const nowDay = isoDay(ledger.now, ledger.offsetAt(ledger.now));
    const yearStart = dayStart(wallMidnight(`${nowDay.slice(0, 4)}-01-01`), ledger.offsetAt);
    const shown = records.filter(
        (record) =>
            (filters.source === null || record.source === filters.source) &&
            (filters.account === null || record.accountIds.includes(filters.account)) &&
            (filters.span === "all" ||
                record.at >= (filters.span === "year" ? yearStart : ledger.now - RECENT_DAYS * MS_PER_DAY))
    );
    const sourceName: Record<ImportSource, string> = {
        bluecoins: sources.bluecoins.value,
        churupitos: sources.churupitos.value,
        csv: sources.csv.value,
        moneyManager: sources.moneyManager.value,
        moneyPro: sources.moneyPro.value,
        notion: sources.notion.value,
        pdf: sources.pdf.value,
        tuCaja: sources.tuCaja.value,
    };
    const accountIds = [...new Set(records.flatMap((record) => record.accountIds))];
    const set = (change: Partial<Filters>) => {
        setFilters((current) => ({ ...current, ...change }));
        setSelectedId(null);
    };
    const spans: readonly { label: string; value: Span }[] = [
        { label: history.anyTime.value, value: "all" },
        { label: history.last30.value, value: "30" },
        { label: history.thisYear.value, value: "year" },
    ];
    const active = shown.find((record) => record.id === selectedId) ?? null;
    const clear = () => {
        setFilters(EMPTY_FILTERS);
        setSelectedId(null);
    };
    const anyFilter = filters.source !== null || filters.account !== null || filters.span !== "all";
    const closeDetail = () => {
        const id = selectedId;
        setSelectedId(null);
        if (id) {
            queueMicrotask(() => rowOf(id)?.focus());
        }
    };
    const removeActive = () => {
        if (active === null) {
            return;
        }
        const index = shown.findIndex((record) => record.id === active.id);
        const next = shown[index + 1] ?? shown[index - 1] ?? null;
        setSelectedId(phone ? null : (next?.id ?? null));
        if (next) {
            queueMicrotask(() => rowOf(next.id)?.focus());
        }
    };
    useEventListener(
        (listener: (event: KeyboardEvent) => void) => {
            window.addEventListener("keydown", listener);
            return () => window.removeEventListener("keydown", listener);
        },
        (event) => {
            const { key, target } = event;
            if (
                phone ||
                active === null ||
                key !== "Escape" ||
                event.defaultPrevented ||
                event.isComposing ||
                (target instanceof Element &&
                    target.closest(
                        "input, textarea, select, [contenteditable=true], [role=dialog], [role=alertdialog]"
                    )) ||
                document.querySelector(
                    "[data-slot=menu-content], [data-slot=dropdown-menu-content], [data-slot=select-content], [data-slot=dialog-content], [data-slot=alert-dialog-content], [data-slot=drawer-popup]"
                )
            ) {
                return;
            }
            event.preventDefault();
            closeDetail();
        }
    );
    const filterBar = (
        <div className="mt-4 flex flex-wrap items-center gap-2" data-flow-group>
            <FilterSelect
                label={history.source.value}
                onPick={(next) => set({ source: sourceOf(next) })}
                options={[
                    { label: history.allSources.value, value: "all" },
                    ...SOURCES.filter((source) => records.some((record) => record.source === source)).map((source) => ({
                        label: sourceName[source],
                        value: source,
                    })),
                ]}
                value={filters.source ?? "all"}
            />
            <FilterSelect
                label={history.account.value}
                onPick={(next) => set({ account: next === "all" ? null : next })}
                options={[
                    { label: history.allAccounts.value, value: "all" },
                    ...accountIds.map((id) => ({ label: named(id), value: id })),
                ]}
                value={filters.account ?? "all"}
            />
            <FilterSelect
                label={history.date.value}
                onPick={(next) => set({ span: next === "30" || next === "year" ? next : "all" })}
                options={spans}
                value={filters.span}
            />
            {anyFilter ? (
                <Button className="max-sm:min-h-11" onClick={clear} size="sm" type="button" variant="ghost">
                    {history.clearFilters}
                </Button>
            ) : null}
        </div>
    );
    if (shown.length === 0) {
        return (
            <div className="mt-4 flex min-w-0 flex-1 flex-col" ref={flowInside}>
                {filterBar}
                <div className="max-sm:hidden">
                    <DesktopHead />
                </div>
                <div className="flex flex-1 flex-col items-center justify-center gap-3 px-4 py-16 text-center">
                    <p className="text-app-body text-app-ink">{history.noMatch}</p>
                    <Button className="max-sm:min-h-11" onClick={clear} size="sm" type="button" variant="outline">
                        {history.clearFilters}
                    </Button>
                </div>
            </div>
        );
    }
    const detail = active ? (
        <aside
            className="@[60rem]:border-app-rule min-w-0 border-t pt-5 @[60rem]:border-t-0 @[60rem]:border-l @[60rem]:ps-5.5 @[60rem]:pt-0"
            key={active.id}
        >
            <HistoryDetail onForget={removeActive} record={active} store={store} />
        </aside>
    ) : null;
    return (
        <div className="mt-4 flex min-w-0 flex-1 flex-col" ref={flowInside}>
            {filterBar}
            <div className="mt-4 flex min-w-0 flex-1 flex-col">
                <div
                    className={cn(
                        "grid min-w-0 items-start gap-x-6 gap-y-6",
                        active && !phone && "@[60rem]:grid-cols-[minmax(0,1fr)_336px]"
                    )}
                    data-flow-group
                >
                    <div className="min-w-0">
                        <div className="max-sm:hidden">
                            <DesktopHead />
                            <DesktopRows
                                onSelect={setSelectedId}
                                records={shown}
                                selectedId={active?.id ?? null}
                                store={store}
                            />
                        </div>
                        <ul
                            className="divide-app-rule border-app-rule group/rows divide-y border-b sm:hidden"
                            data-flow-group
                            {...rowsEnter}
                        >
                            {shown.map((record, index) => (
                                <li className={cn(ROW_WRAP, IMPORT_ROW)} key={record.id} style={importRowStyle(index)}>
                                    <RecordLine onClick={() => setSelectedId(record.id)} record={record} />
                                </li>
                            ))}
                        </ul>
                    </div>
                    {phone ? null : detail}
                </div>
            </div>
            {phone && active ? (
                <Drawer
                    onOpenChange={(next) => {
                        if (!next) {
                            setSelectedId(null);
                        }
                    }}
                    open
                    showSwipeHandle
                    swipeDirection="down"
                >
                    <DrawerContent
                        className="app-shell ph-no-capture bg-app-float text-app-ink border-app-rule data-[swipe-direction=down]:rounded-t-app-2xl max-h-[92dvh]"
                        finalFocus={() => rowOf(active.id)}
                    >
                        <DrawerTitle className="sr-only">{active.name}</DrawerTitle>
                        <div
                            className="app-rise-in flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pt-1 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
                            key={active.id}
                        >
                            <HistoryDetail onForget={removeActive} record={active} store={store} />
                        </div>
                    </DrawerContent>
                </Drawer>
            ) : null}
        </div>
    );
}
