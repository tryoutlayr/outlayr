import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import ArrowUp01Icon from "@hugeicons/core-free-icons/ArrowUp01Icon";
import HelpCircleIcon from "@hugeicons/core-free-icons/HelpCircleIcon";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "panelui-web/button";
import { Table } from "panelui-web/table";
import { useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { MerchantTile } from "@/components/ledger/tiles";
import { IconButton } from "@/components/ui/icon-button";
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
import { RuleDialog } from "./rule-dialog";
import type { LedgerList } from "./use-ledger-list";

const PAGE_SIZE = 20;
const ROW = "relative hover:bg-app-hover aria-selected:bg-app-tint/10";
const MUTED = "text-muted-foreground";
const FIGURE = "font-mono tabular-nums";
const HIDE = {
    category: "hidden @2xl:table-cell",
    charges: "hidden @xl:table-cell",
    latest: "hidden @3xl:table-cell",
    share: "hidden @5xl:table-cell",
};
const WIDTH = {
    category: "w-40",
    charges: "w-28",
    latest: "w-24",
    share: "w-44",
    spent: "w-32",
    trailing: "hidden w-8 @xl:table-cell",
};
const SORT_BUTTON =
    "-mx-1 inline-flex min-h-9 items-center gap-1 rounded-app-sm px-1 text-start whitespace-nowrap outline-none hover:text-app-ink focus-visible:underline";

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
        <Table.Head align={align} aria-sort={active ? direction : "none"} className={className} scope="col">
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
        </Table.Head>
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
    selected: string | null;
}

export function MerchantGroups({ data, list, onDismiss, onOpen, onShowEntries, selected }: MerchantGroupsProps) {
    const { ledger } = useDashboard();
    const copy = useIntlayer("dashboard-merchant-groups");
    const date = useDateFormat();
    const { money } = useDisplayFormat();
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
    const openRule = (groupRows: readonly FoldedRow[]) => setRuleRows(groupRows);

    return (
        <div className="@container min-w-0">
            <Table aria-label={copy.tableLabel.value} className="table-fixed" framed>
                <Table.Header>
                    <Table.Row>
                        <Table.Head scope="col">{copy.merchant}</Table.Head>
                        <Table.Head className={`${HIDE.category} ${WIDTH.category}`} scope="col">
                            {copy.category}
                        </Table.Head>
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
                        <Table.Head className={`${HIDE.share} ${WIDTH.share}`} scope="col">
                            {copy.share}
                        </Table.Head>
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
                        <Table.Head className={WIDTH.trailing} scope="col" />
                    </Table.Row>
                </Table.Header>
                <Table.Body>
                    {shown.flatMap((group) => {
                        const isOpen = expanded.has(group.key);
                        const label = group.unlabelled ? copy.noMerchant.value : group.name;
                        const categoryName = list.names.category(group.categoryId);
                        const latest = date.day(group.latestDay);
                        const groupRow = (
                            <Table.Row className={ROW} key={`g:${group.key}`}>
                                <Table.Cell className="max-w-0">
                                    <button
                                        aria-expanded={isOpen}
                                        aria-label={copy.chargesAt({ name: label }).value}
                                        className="flex min-h-11 w-full min-w-0 items-center gap-2 text-start font-medium outline-none after:absolute after:inset-0 focus-visible:underline"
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
                                </Table.Cell>
                                <Table.Cell className={`max-w-0 ${HIDE.category}`}>
                                    <span className="flex min-w-0 items-center gap-1.5">
                                        <span
                                            className={`truncate ${group.categoryId === UNCATEGORIZED_ID ? "text-app-warn" : ""}`}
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
                                </Table.Cell>
                                <Table.Cell className={`${FIGURE} ${HIDE.charges}`}>{count(group.charges)}</Table.Cell>
                                <Table.Cell className={`${FIGURE} ${MUTED} ${HIDE.latest}`}>{latest}</Table.Cell>
                                <Table.Cell className={HIDE.share}>
                                    <span className="flex w-full items-center justify-between gap-2.5">
                                        <span
                                            aria-hidden
                                            className="bg-app-rule block h-1 w-16 overflow-hidden rounded-full"
                                        >
                                            <span
                                                className="bg-app-ink block h-full rounded-full"
                                                style={{ width: `${group.share * 100}%` }}
                                            />
                                        </span>
                                        <span className={`${FIGURE} ${MUTED} text-app-label w-10 text-end`}>
                                            {percent.format(group.share)}
                                        </span>
                                    </span>
                                </Table.Cell>
                                <Table.Cell align="end" className={`${FIGURE} ${WIDTH.spent}`}>
                                    {money(group.spent, ledger.currency)}
                                    <span className="text-muted-foreground text-app-caption block font-sans @xl:hidden">
                                        {group.charges === 1
                                            ? copy.expenseOne
                                            : copy.expenses({ count: count(group.charges) })}
                                    </span>
                                </Table.Cell>
                                <Table.Cell className={WIDTH.trailing} />
                            </Table.Row>
                        );
                        if (!isOpen) {
                            return [groupRow];
                        }
                        const charges = group.rows.map((row, index) => {
                            const name = row.note.trim() || list.names.category(row.topId);
                            const when = [list.names.account(row.accountId), date.day(row.day)]
                                .filter(Boolean)
                                .join(" · ");
                            return (
                                <Table.Row
                                    aria-selected={selected === row.id}
                                    className={`${ROW} app-row-in`}
                                    key={`r:${row.id}`}
                                    style={rowStyle(index)}
                                >
                                    <Table.Cell className="max-w-0">
                                        <button
                                            className="flex min-h-11 w-full min-w-0 items-center ps-4 text-start outline-none after:absolute after:inset-0 focus-visible:underline @xl:ps-7"
                                            data-entry-opener={row.id}
                                            onClick={() => onOpen(row)}
                                            type="button"
                                        >
                                            <span className="sr-only">{`${copy.openAction.value} `}</span>
                                            <span className="flex min-w-0 flex-col">
                                                <span className="truncate">{name}</span>
                                                <span
                                                    className={`${MUTED} text-app-caption wrap-anywhere whitespace-normal @3xl:hidden`}
                                                >
                                                    {when}
                                                </span>
                                            </span>
                                        </button>
                                    </Table.Cell>
                                    <Table.Cell className={`max-w-0 ${HIDE.category}`}>
                                        <span
                                            className={`block truncate ${row.topId === UNCATEGORIZED_ID ? "text-app-warn" : ""}`}
                                        >
                                            {list.names.category(row.topId)}
                                        </span>
                                    </Table.Cell>
                                    <Table.Cell className={`${MUTED} max-w-0 truncate ${HIDE.charges}`}>
                                        <span className="sr-only">{`${copy.account.value}: `}</span>
                                        {list.names.account(row.accountId)}
                                    </Table.Cell>
                                    <Table.Cell className={`${FIGURE} ${MUTED} ${HIDE.latest}`}>
                                        {date.day(row.day)}
                                    </Table.Cell>
                                    <Table.Cell className={HIDE.share} />
                                    <Table.Cell align="end" className={`${FIGURE} ${WIDTH.spent}`}>
                                        {money(-figureOf(ledger, row).amount, ledger.currency)}
                                    </Table.Cell>
                                    <Table.Cell className={WIDTH.trailing}>
                                        <HugeiconsIcon
                                            aria-hidden
                                            className={`${MUTED} block`}
                                            icon={ArrowRight01Icon}
                                            size={14}
                                            strokeWidth={2}
                                        />
                                    </Table.Cell>
                                </Table.Row>
                            );
                        });
                        return [
                            groupRow,
                            ...charges,
                            <Table.Row
                                className="app-row-in bg-transparent hover:bg-transparent"
                                key={`f:${group.key}`}
                                style={rowStyle(charges.length)}
                            >
                                <Table.Cell className="p-0!" colSpan={2}>
                                    <div className="bg-app-hover flex w-[100cqw] flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2 whitespace-normal">
                                        <span className={`${MUTED} text-app-label`}>{copy.averageCharge}</span>
                                        <span className={`${FIGURE} text-app-label font-medium`}>
                                            {money(group.average, ledger.currency)}
                                        </span>
                                        {group.unlabelled ? (
                                            <span className={`${MUTED} text-app-caption`}>{copy.noMerchantHint}</span>
                                        ) : (
                                            <span className="ms-auto flex flex-wrap items-center gap-2">
                                                <Button
                                                    className="h-auto max-w-full min-w-0 shrink py-1 wrap-anywhere whitespace-normal"
                                                    onClick={() => onShowEntries(group.name)}
                                                    size="sm"
                                                    variant="ghost"
                                                >
                                                    {copy.viewEntries({ name: group.name })}
                                                </Button>
                                                <Button
                                                    onClick={() => openRule(group.rows)}
                                                    size="sm"
                                                    variant="outline"
                                                >
                                                    {copy.createRule}
                                                </Button>
                                            </span>
                                        )}
                                    </div>
                                </Table.Cell>
                            </Table.Row>,
                        ];
                    })}
                </Table.Body>
            </Table>
            <footer
                className={`${MUTED} text-app-label flex flex-wrap items-center gap-x-4 gap-y-2 border-t px-3 py-2`}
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
