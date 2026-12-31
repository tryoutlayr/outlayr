import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import ArrowUp01Icon from "@hugeicons/core-free-icons/ArrowUp01Icon";
import HelpCircleIcon from "@hugeicons/core-free-icons/HelpCircleIcon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { MerchantTile } from "@/components/ledger/tiles";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { UNCATEGORIZED_ID } from "@/lib/dashboard-series-ledger";
import { useNumberLocale } from "@/lib/exchange-locale";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { photoSrc } from "@/lib/photo-src";

import { useDateFormat } from "../home/format";
import { figureOf } from "../home/rows";
import type { FoldedRow } from "../home/rows";
import { merchantGroupsOf, sortMerchantGroups, SPENDING_FIRST } from "./merchant-groups-model";
import type { MerchantSort, MerchantSortKey } from "./merchant-groups-model";
import { pageOf } from "./model";
import { RuleDialog } from "./rule-dialog-lazy";
import type { LedgerList } from "./use-ledger-list";

const PAGE_SIZE = 20;
const ROW = "relative hover:bg-app-hover aria-selected:bg-app-tint/10 [&>td]:h-[57px]! [&>td]:py-0!";
const MUTED = "text-muted-foreground";
const FIGURE = "font-mono tabular-nums";
const HIDE = {
    category: "hidden @2xl:table-cell",
    charges: "hidden @xl:table-cell",
    latest: "hidden @3xl:table-cell",
    share: "hidden @5xl:table-cell",
};
const WIDTH = {
    category: "w-[19%]",
    charges: "w-[10%]",
    latest: "w-[11%]",
    share: "w-[19%]",
    spent: "w-px @4xl:w-[16%] whitespace-nowrap",
    trailing: "hidden w-9 @xl:table-cell",
};
const SORT_BUTTON =
    "-mx-1 inline-flex min-h-9 items-center gap-1 rounded-app-sm px-1 text-start whitespace-nowrap hover:text-app-ink";

const rowStyle = (index: number): CSSProperties & { "--i": number } => ({ "--i": Math.min(index, 12) });

const percentFormats = new Map<string, Intl.NumberFormat>();

const percentFormat = (locale: string) => {
    const known = percentFormats.get(locale);
    if (known) {
        return known;
    }
    const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 1, style: "percent" });
    percentFormats.set(locale, format);
    return format;
};

interface SortHeadProps {
    active: boolean;
    align?: "end" | "start";
    children: ReactNode;
    className?: string;
    desc: boolean;
    label: string;
    onSort: () => void;
}

function SortHead({ active, align = "start", children, className = "", desc, label, onSort }: SortHeadProps) {
    const copy = useIntlayer("dashboard-merchant-groups");
    const direction = desc ? "descending" : "ascending";
    return (
        <TableHead align={align} aria-sort={active ? direction : "none"} className={className} scope="col">
            <button
                aria-label={copy.sortBy({ column: label }).value}
                className={SORT_BUTTON}
                onClick={onSort}
                type="button"
            >
                {children}
                <HugeiconsIcon
                    aria-hidden
                    className={active ? "" : "opacity-0"}
                    icon={active && !desc ? ArrowUp01Icon : ArrowDown01Icon}
                    size={12}
                    strokeWidth={2}
                />
            </button>
        </TableHead>
    );
}

export function useMerchantView(
    active: boolean,
    rows: readonly FoldedRow[],
    list: LedgerList,
    scope: string,
    selected: string | undefined
) {
    const { ledger } = useDashboard();
    const { locale } = useLocale();
    const [sort, setSort] = useState<MerchantSort>(SPENDING_FIRST);
    const [paging, setPaging] = useState({ scope, page: 0 });
    if (!active) {
        return null;
    }
    const model = merchantGroupsOf(ledger, rows, {
        imageKeyOf: (row) => list.catalog.transaction(row.id)?.imageKey,
    });
    const groups = sortMerchantGroups(model.groups, sort, locale);
    const index =
        selected === undefined ? -1 : groups.findIndex((group) => group.rows.some((row) => row.id === selected));
    const requested = paging.scope === scope ? paging.page : 0;
    const page = pageOf(groups.length, index < 0 ? requested : Math.floor(index / PAGE_SIZE), PAGE_SIZE);
    if (paging.scope !== scope || paging.page !== page.page) {
        setPaging({ scope, page: page.page });
    }
    const shown = groups.slice(page.first, page.last);
    const onSort = (by: MerchantSortKey) => {
        setPaging({ scope, page: 0 });
        setSort((current) => (current.by === by ? { by, desc: !current.desc } : { by, desc: true }));
    };
    return {
        model,
        groups,
        sort,
        onSort,
        page,
        shown,
        selectedKey: groups[index]?.key ?? null,
        order: groups.flatMap((group) => group.rows),
        setPage: (next: number) => setPaging({ scope, page: next }),
    };
}

export type MerchantView = NonNullable<ReturnType<typeof useMerchantView>>;

interface MerchantGroupsProps {
    data: MerchantView;
    list: LedgerList;
    onDismiss: () => void;
    onOpen: (row: FoldedRow) => void;
    onShowEntries: (name: string) => void;
    onToggleMerchant: () => void;
    selected: string | null;
}

export function MerchantGroups({
    data,
    list,
    onDismiss,
    onOpen,
    onShowEntries,
    onToggleMerchant,
    selected,
}: MerchantGroupsProps) {
    const { ledger } = useDashboard();
    const copy = useIntlayer("dashboard-merchant-groups");
    const { columns } = useIntlayer("dashboard-ledger");
    const date = useDateFormat();
    const { money } = useDisplayFormat();
    const spentOn = (row: FoldedRow) => {
        const { shown } = figureOf(ledger, row);
        return money(-shown.amount, shown.currency);
    };
    const numberLocale = useNumberLocale();
    const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
    const [ruleRows, setRuleRows] = useState<readonly FoldedRow[] | null>(null);
    const { model, groups, sort, onSort, page: view, shown, selectedKey } = data;
    const [lastKey, setLastKey] = useState<string | null>(null);
    if (selectedKey !== lastKey) {
        setLastKey(selectedKey);
        if (selectedKey !== null && !expanded.has(selectedKey)) {
            setExpanded(new Set(expanded).add(selectedKey));
        }
    }
    const percent = percentFormat(numberLocale);
    const count = (value: number) => value.toLocaleString(numberLocale);
    const namedCount = groups.filter((group) => !group.unlabelled).length;

    const toggle = (key: string) => {
        if (key === selectedKey) {
            onDismiss();
        }
        setExpanded((current) => {
            const next = new Set(current);
            if (!next.delete(key)) {
                next.add(key);
            }
            return next;
        });
    };
    const setPage = (page: number) => {
        if (selected !== null) {
            onDismiss();
        }
        data.setPage(page);
    };

    return (
        <div className="@container flex min-w-0 flex-col">
            <div className="flex min-h-[54px] min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border-b px-1">
                <span className="text-app-label text-app-ink font-semibold">{copy.tableLabel}</span>
                <span className="text-muted-foreground text-app-caption font-mono tabular-nums">
                    {namedCount === 1 ? copy.merchantsOne : copy.merchants({ count: count(namedCount) })}
                </span>
                <span className="ms-auto flex items-center gap-2">
                    <span className="text-muted-foreground text-app-label">{columns.byMerchant}</span>
                    <Switch aria-label={columns.byMerchant.value} checked onCheckedChange={onToggleMerchant} />
                </span>
                <span className="text-muted-foreground text-app-label flex items-baseline gap-2">
                    {copy.totalSpent}
                    <span className="text-app-ink text-app-label font-mono font-medium tabular-nums">
                        {money(model.total, ledger.currency)}
                    </span>
                </span>
            </div>
            <Table
                aria-label={copy.tableLabel.value}
                className="table-auto @5xl:table-fixed @max-xl:[&_td]:px-1.5! [&_th]:h-[37px]! [&_th]:py-0! @max-xl:[&_th]:px-1.5!"
                containerClassName="overflow-visible"
                variant="flush"
            >
                <TableHeader>
                    <TableRow>
                        <TableHead scope="col">{copy.merchant}</TableHead>
                        <TableHead className={`${HIDE.category} ${WIDTH.category}`} scope="col">
                            {copy.category}
                        </TableHead>
                        <SortHead
                            active={sort.by === "frequency"}
                            className={`${HIDE.charges} ${WIDTH.charges}`}
                            desc={sort.desc}
                            label={copy.charges.value}
                            onSort={() => onSort("frequency")}
                        >
                            {copy.charges}
                        </SortHead>
                        <SortHead
                            active={sort.by === "latest"}
                            className={`${HIDE.latest} ${WIDTH.latest}`}
                            desc={sort.desc}
                            label={copy.latest.value}
                            onSort={() => onSort("latest")}
                        >
                            {copy.latest}
                        </SortHead>
                        <SortHead
                            active={sort.by === "spending"}
                            align="end"
                            className={WIDTH.spent}
                            desc={sort.desc}
                            label={copy.spent.value}
                            onSort={() => onSort("spending")}
                        >
                            {copy.spent}
                        </SortHead>
                        <TableHead className={`${HIDE.share} ${WIDTH.share}`} scope="col">
                            {copy.share}
                        </TableHead>
                        <TableHead className={WIDTH.trailing} scope="col" />
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {shown.flatMap((group) => {
                        const isOpen = expanded.has(group.key);
                        const label = group.unlabelled ? copy.noMerchant.value : group.name;
                        const categoryName = list.names.category(group.categoryId);
                        const latest = date.day(group.latestDay);
                        const groupRow = (
                            <TableRow className={ROW} key={`g:${group.key}`}>
                                <TableCell className="max-w-0">
                                    <button
                                        aria-expanded={isOpen}
                                        aria-label={copy.chargesAt({ name: label }).value}
                                        className="after:rounded-app-sm focus-visible:after:outline-app-focus flex min-h-11 w-full min-w-0 items-center gap-1 py-1.5 text-start font-medium outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 @xl:gap-2"
                                        onClick={() => toggle(group.key)}
                                        type="button"
                                    >
                                        <HugeiconsIcon
                                            aria-hidden
                                            className={`${MUTED} shrink-0`}
                                            icon={isOpen ? ArrowDown01Icon : ArrowRight01Icon}
                                            size={16}
                                            strokeWidth={2}
                                        />
                                        <span className="hidden @sm:contents">
                                            {group.unlabelled ? (
                                                <span className="bg-app-fill text-muted-foreground rounded-app-md flex size-[26px] shrink-0 items-center justify-center">
                                                    <HugeiconsIcon
                                                        aria-hidden
                                                        icon={HelpCircleIcon}
                                                        size={14}
                                                        strokeWidth={2}
                                                    />
                                                </span>
                                            ) : (
                                                <MerchantTile
                                                    imageUrl={photoSrc(group.imageKey)}
                                                    name={group.name}
                                                    size="lg"
                                                />
                                            )}
                                        </span>
                                        <span className="flex min-w-0 flex-col">
                                            <span className="truncate">{label}</span>
                                            <span
                                                className={`${MUTED} text-app-caption wrap-anywhere whitespace-normal @3xl:hidden`}
                                            >
                                                {categoryName ? (
                                                    <span className="@2xl:hidden">{categoryName} · </span>
                                                ) : null}
                                                {latest}
                                            </span>
                                        </span>
                                    </button>
                                </TableCell>
                                <TableCell className={`max-w-0 ${HIDE.category}`}>
                                    <span className="flex min-w-0 items-center gap-1.5">
                                        <span
                                            className={`wrap-anywhere whitespace-normal ${group.categoryId === UNCATEGORIZED_ID ? "text-app-warn" : ""}`}
                                        >
                                            {categoryName}
                                        </span>
                                        {group.categoryCount > 1 ? (
                                            <span className={`${MUTED} text-app-caption shrink-0`}>
                                                {copy.moreCategoriesShort({ count: String(group.categoryCount - 1) })}
                                                <span className="sr-only">
                                                    {" "}
                                                    {group.categoryCount === 2
                                                        ? copy.moreCategory
                                                        : copy.moreCategories({
                                                              count: String(group.categoryCount - 1),
                                                          })}
                                                </span>
                                            </span>
                                        ) : null}
                                    </span>
                                </TableCell>
                                <TableCell className={`${FIGURE} ${HIDE.charges}`}>{count(group.charges)}</TableCell>
                                <TableCell className={`${FIGURE} ${MUTED} ${HIDE.latest}`}>{latest}</TableCell>
                                <TableCell align="end" className={`${FIGURE} ${WIDTH.spent}`}>
                                    {money(group.spent, ledger.currency)}
                                    <span className="text-muted-foreground text-app-caption block whitespace-normal @xl:hidden">
                                        {group.charges === 1
                                            ? copy.expenseOne
                                            : copy.expenses({ count: count(group.charges) })}
                                    </span>
                                </TableCell>
                                <TableCell className={HIDE.share}>
                                    <span className="flex w-full items-center gap-2.5">
                                        <span
                                            aria-hidden
                                            className="bg-app-rule rounded-app-xs block h-2 w-16 overflow-hidden"
                                        >
                                            <span
                                                className="rounded-app-xs block h-full"
                                                style={{
                                                    backgroundColor:
                                                        ledger.categories.get(group.categoryId)?.color ??
                                                        "var(--color-app-ink)",
                                                    width: `${group.share * 100}%`,
                                                }}
                                            />
                                        </span>
                                        <span className={`${FIGURE} ${MUTED} text-app-caption w-9 shrink-0 text-end`}>
                                            {percent.format(group.share)}
                                        </span>
                                    </span>
                                </TableCell>
                                <TableCell className={WIDTH.trailing} />
                            </TableRow>
                        );
                        if (!isOpen) {
                            return [groupRow];
                        }
                        const charges = (
                            <div className="app-row-in px-4 py-4" style={rowStyle(0)}>
                                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                                    <span className="text-app-title text-app-ink min-w-0 truncate font-semibold">
                                        {copy.chargesAt({ name: label })}
                                    </span>
                                    {group.unlabelled ? (
                                        <span className={`${MUTED} text-app-caption`}>{copy.noMerchantHint}</span>
                                    ) : null}
                                    <span className={`${MUTED} text-app-label flex items-baseline gap-2`}>
                                        {copy.averageCharge}
                                        <span className={`${FIGURE} text-app-ink font-medium`}>
                                            {money(group.average, ledger.currency)}
                                        </span>
                                    </span>
                                    <span className="flex-1" />
                                    {group.unlabelled ? null : (
                                        <>
                                            <Button
                                                className="text-app-label h-auto min-w-0 gap-1 p-0 font-medium wrap-anywhere whitespace-normal"
                                                look="panel"
                                                onClick={() => onShowEntries(group.name)}
                                                size="sm"
                                                variant="ghost"
                                            >
                                                {copy.viewEntries({ name: group.name })}
                                                <HugeiconsIcon icon={ArrowRight01Icon} size={13} strokeWidth={2} />
                                            </Button>
                                            <Button
                                                look="panel"
                                                onClick={() => setRuleRows(group.rows)}
                                                size="sm"
                                                variant="outline"
                                            >
                                                {copy.createRule}
                                            </Button>
                                        </>
                                    )}
                                </div>
                                <div className="mt-3 flex flex-col">
                                    {group.rows.map((row) => (
                                        <button
                                            aria-current={selected === row.id ? "true" : undefined}
                                            className="aria-[current=true]:outline-app-tint text-app-label hover:bg-app-hover flex min-h-10 w-full items-center gap-3 border-b px-1 py-2 text-start last:border-b-0 focus-visible:-outline-offset-2 aria-[current=true]:outline aria-[current=true]:-outline-offset-1"
                                            data-entry-opener={row.id}
                                            key={row.id}
                                            onClick={() => onOpen(row)}
                                            type="button"
                                        >
                                            <span className={`${FIGURE} ${MUTED} shrink-0`}>{date.day(row.day)}</span>
                                            <span aria-hidden className={MUTED}>
                                                ·
                                            </span>
                                            <span className="min-w-0 truncate">
                                                {list.names.account(row.accountId)}
                                            </span>
                                            <span
                                                className={`${FIGURE} text-app-spend ms-auto shrink-0 text-end font-medium`}
                                            >
                                                {spentOn(row)}
                                            </span>
                                        </button>
                                    ))}
                                </div>
                            </div>
                        );
                        return [
                            groupRow,
                            <TableRow className="hover:bg-transparent" key={`c:${group.key}`}>
                                <TableCell className="p-0!" colSpan={7}>
                                    {charges}
                                </TableCell>
                            </TableRow>,
                        ];
                    })}
                </TableBody>
            </Table>
            <footer
                className={`${MUTED} text-app-label flex min-h-11 flex-wrap items-center gap-x-4 gap-y-2 border-t px-4 py-1.5`}
            >
                <span>{namedCount === 1 ? copy.merchantsOne : copy.merchants({ count: count(namedCount) })}</span>
                <span>{model.expenses === 1 ? copy.expenseOne : copy.expenses({ count: count(model.expenses) })}</span>
                {view.pages > 1 ? (
                    <span className="flex items-center gap-1">
                        <span className={`${FIGURE} ${MUTED}`}>
                            {copy.pageRange({
                                first: count(view.first + 1),
                                last: count(view.last),
                                total: count(groups.length),
                            })}
                        </span>
                        <IconButton
                            disabled={view.page === 0}
                            icon={ArrowLeft01Icon}
                            label={copy.previousPage.value}
                            onClick={() => setPage(view.page - 1)}
                            size="sm"
                        />
                        <IconButton
                            disabled={view.page === view.pages - 1}
                            icon={ArrowRight01Icon}
                            label={copy.nextPage.value}
                            onClick={() => setPage(view.page + 1)}
                            size="sm"
                        />
                    </span>
                ) : null}
                <span className="ms-auto flex items-baseline gap-2">
                    <span>{copy.totalSpent}</span>
                    <span className={`${FIGURE} text-app-ink font-medium`}>{money(model.total, ledger.currency)}</span>
                </span>
            </footer>
            {ruleRows === null ? null : (
                <RuleDialog
                    onCreated={() => setRuleRows(null)}
                    onOpenChange={(isOpen) => {
                        if (!isOpen) {
                            setRuleRows(null);
                        }
                    }}
                    open
                    picked={ruleRows}
                />
            )}
        </div>
    );
}
