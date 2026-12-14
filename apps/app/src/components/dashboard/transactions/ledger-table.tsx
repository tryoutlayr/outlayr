import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import Calendar02Icon from "@hugeicons/core-free-icons/Calendar02Icon";
import Invoice01Icon from "@hugeicons/core-free-icons/Invoice01Icon";
import RepeatIcon from "@hugeicons/core-free-icons/RepeatIcon";
import { HugeiconsIcon } from "@hugeicons/react";
import { Avatar } from "panelui-web/avatar";
import { Table } from "panelui-web/table";
import { Fragment, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Empty } from "@/components/dashboard/home/empty";
import type { EmptyColumn, EmptyContent } from "@/components/dashboard/home/empty";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { AccountTile, FeeTile, MerchantTile, TransferTile } from "@/components/ledger/tiles";
import { Checkbox } from "@/components/ui/checkbox";
import { editableDoc } from "@/lib/bulk-writes";
import { UNCATEGORIZED_ID } from "@/lib/dashboard-series-ledger";
import type { Ledger, LedgerRow, LedgerTransfer } from "@/lib/dashboard-series-ledger";
import { useNumberLocale } from "@/lib/exchange-locale";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { photoSrc } from "@/lib/photo-src";
import { cn } from "@/lib/utils";

import { useDateFormat } from "../home/format";
import { figureOf } from "../home/rows";
import type { FoldedRow } from "../home/rows";
import type { Column, LayoutControls } from "./columns";
import { CellButton, InlineCell, amountDraft } from "./inline-edit";
import type { Editing, InlineField, InlineWrites } from "./inline-edit";
import { dayRunsOf, installmentTags, tally } from "./model";
import { CategoryPicker, RowMenu } from "./row-actions";
import type { RowWrites } from "./row-actions";
import { TagPicker } from "./tag-picker";
import type { EntryAuthors } from "./use-entry-authors";
import type { LedgerList } from "./use-ledger-list";

const FIGURE = "font-mono tabular-nums @max-xl:w-px @max-xl:whitespace-nowrap";
const MUTED = "text-muted-foreground truncate";
const ROW = "group/row relative hover:bg-app-hover aria-selected:bg-app-tint/10";
const OPEN = "before:absolute before:inset-y-0 before:start-0 before:w-0.5 before:bg-app-tint before:content-['']";
const NO_ROWS: readonly FoldedRow[] = [];
const PICK = "relative z-1 w-9 pe-0 ps-4 @max-xl:w-7";
const CAPTION = "text-muted-foreground text-app-caption block min-w-0 font-normal";
const CELL = "h-[52px]! py-0! in-data-[density=compact]:h-11!";
const HEAD = "h-[37px]! py-0!";
const ENTRY_COLUMNS: readonly Column[] = [
    "merchant",
    "category",
    "account",
    "date",
    "tags",
    "loggedBy",
    "notes",
    "paidVia",
    "amount",
];

type HeadKey = Column | "fee" | "from" | "received" | "sent" | "to";
type LedgerCopy = ReturnType<typeof useIntlayer<"dashboard-ledger">>;
type TransactionsCopy = ReturnType<typeof useIntlayer<"dashboard-transactions">>;

export interface TablePicking {
    all: boolean;
    onPick: (id: string) => void;
    onPickAll: () => void;
    some: boolean;
}

interface CaptionExtra {
    account?: string;
    color?: string;
    tags?: string;
}

/** Ordered by the width at which a caption part hides, so separators can hide with the parts before them. */
const HIDE_AT = ["@xl:hidden", "@3xl:hidden", "@4xl:hidden", "@5xl:hidden", ""] as const;

interface CaptionPart {
    hide: number;
    key: string;
    node: ReactNode;
}

/** Everything a row shares with every other row. One object, so a memoized row's props stay shallow-equal. */
interface TableShared {
    selecting: boolean;
    authors: EntryAuthors;
    bulk: TransactionsCopy["bulk"];
    columns: readonly Column[];
    date: ReturnType<typeof useDateFormat>;
    grouped: boolean;
    inline: InlineWrites;
    installmentOf: TransactionsCopy["installmentOf"];
    kind: TransactionsCopy["kind"];
    layout: LayoutControls;
    ledger: Ledger;
    list: LedgerList;
    moneyGroups: ReturnType<typeof useDisplayFormat>["moneyGroups"];
    numberLocale: string;
    onDelete: (id: string) => void;
    onEditMerchant: (id: string) => void;
    onEndEdit: () => void;
    onOpen: (row: FoldedRow) => void;
    onPick: (id: string) => void;
    onStartEdit: (field: InlineField, id: string) => void;
    onTagEscape: (id: string) => void;
    onTagFocus: (id: string) => void;
    plans: ReturnType<typeof installmentTags>;
    received: TransactionsCopy["detail"]["received"];
    sent: TransactionsCopy["detail"]["sent"];
    recurring: TransactionsCopy["recurring"];
    transfers: boolean;
    words: LedgerCopy;
    writes: RowWrites;
}

interface LedgerTableProps {
    authors: EntryAuthors;
    editing: Editing | null;
    empty?: EmptyContent;
    grouped?: boolean;
    inline: InlineWrites;
    label: string;
    layout: LayoutControls;
    list: LedgerList;
    /** Every row the paged `rows` came from, so a day cut by a page edge keeps its whole count and net. */
    listed: readonly FoldedRow[];
    onDelete: (id: string) => void;
    onEditMerchant: (id: string) => void;
    onEndEdit: () => void;
    onOpen: (row: FoldedRow) => void;
    onStartEdit: (field: InlineField, id: string) => void;
    onTagEscape: (id: string) => void;
    onTagFocus: (id: string) => void;
    onUpcomingChange: (expanded: boolean) => void;
    pagination?: ReactNode;
    picked: ReadonlySet<string>;
    picking: TablePicking;
    rows: readonly FoldedRow[];
    selected: string | null;
    tagFocus: string | null;
    transfers: boolean;
    upcoming?: readonly FoldedRow[];
    upcomingExpanded: boolean;
    writes: RowWrites;
}

interface RowProps<Row extends FoldedRow> {
    barAnimate: boolean;
    editing: InlineField | null;
    picked: boolean;
    planned: boolean;
    row: Row;
    selected: boolean;
    shared: TableShared;
    tagFocused: boolean;
}

const dueDay = (date: TableShared["date"], today: string, day: string) =>
    day.slice(0, 4) === today.slice(0, 4) ? date.day(day) : date.full(day);

const openCell = (selected: boolean, barAnimate: boolean) =>
    cn(PICK, CELL, selected && OPEN, selected && barAnimate && "app-bar-in");

const figureText = (
    moneyGroups: TableShared["moneyGroups"],
    amount: number,
    currency: string,
    sign?: "always" | "auto"
) =>
    moneyGroups(amount, currency, sign).map((group, index, groups) => (
        <Fragment key={index}>
            <span className="whitespace-nowrap">{group}</span>
            {index < groups.length - 1 ? <wbr /> : null}
        </Fragment>
    ));

function AuthorCell({ authors, row }: { authors: EntryAuthors; row: FoldedRow }) {
    const logger = authors.authorOf(row);
    const author = authors.labelOf(logger);
    const authorName = (logger === null ? null : authors.names.get(logger)) ?? author;
    return author === null ? null : (
        <span className="flex min-w-0 items-center gap-2">
            <Avatar name={authorName ?? author} size="xs" />
            <span className="truncate">{author}</span>
        </span>
    );
}

function Caption({
    category,
    day,
    extra,
    planned = false,
    shared,
}: {
    category: ReactNode;
    day: string;
    extra?: CaptionExtra;
    planned?: boolean;
    shared: TableShared;
}) {
    const { account, color, tags } = extra ?? {};
    const { date, grouped, layout, ledger } = shared;
    const dayOf = planned ? (value: string) => dueDay(date, ledger.today, value) : (value: string) => date.day(value);
    const when = planned || (!grouped && layout.shown("date")) ? dayOf(day) : null;
    const what = category !== null && layout.shown("category") ? category : null;
    const shownAccount = account && layout.shown("account") ? account : null;
    const shownTags = tags && layout.shown("tags") ? tags : null;
    // An upcoming row still needs a due date when the date column is hidden.
    const dueOnly = planned && grouped && !layout.shown("date");
    const parts: CaptionPart[] = [];
    if (when !== null) {
        parts.push({ hide: dueOnly ? 4 : 1, key: "date", node: when });
    }
    if (what !== null) {
        parts.push({
            hide: 0,
            key: "category",
            node: (
                <span className="inline-flex max-w-full min-w-0 items-center gap-1 align-bottom">
                    {color ? (
                        <span
                            aria-hidden
                            className="size-1.5 shrink-0 rounded-full"
                            style={{ backgroundColor: color }}
                        />
                    ) : null}
                    <span className="min-w-0 wrap-anywhere whitespace-normal">{what}</span>
                </span>
            ),
        });
    }
    if (shownAccount !== null) {
        parts.push({ hide: 2, key: "account", node: shownAccount });
    }
    if (shownTags !== null) {
        parts.push({ hide: 3, key: "tags", node: shownTags });
    }
    if (parts.length === 0) {
        return null;
    }
    return (
        <span className={`${CAPTION} @max-xl:wrap-anywhere @max-xl:whitespace-normal ${dueOnly ? "" : "@5xl:hidden"}`}>
            {parts.map((part, index) => {
                // A separator shows only while some earlier part is still visible.
                const before = Math.max(-1, ...parts.slice(0, index).map((each) => each.hide));
                return (
                    <span className={HIDE_AT[part.hide]} key={part.key}>
                        {before >= 0 ? <span className={HIDE_AT[before]}> · </span> : null}
                        {part.node}
                    </span>
                );
            })}
        </span>
    );
}

function MerchantCell({
    fee,
    name,
    planned,
    raw,
    reviewing,
    row,
    rowTags,
    selected,
    shared,
    top,
}: {
    fee: boolean;
    name: string;
    planned: boolean;
    raw: ReturnType<LedgerList["catalog"]["transaction"]>;
    reviewing: boolean;
    row: FoldedRow & LedgerRow;
    rowTags: ReturnType<LedgerList["tagsOf"]>;
    selected: boolean;
    shared: TableShared;
    top: ReturnType<Ledger["categories"]["get"]>;
}) {
    const { installmentOf, list, onOpen, plans, recurring, words } = shared;
    const { record } = useIntlayer("dashboard-transactions");
    const plan = raw?.installmentId ? plans.get(raw.installmentId) : undefined;
    return (
        <span className="relative flex min-w-0 items-center gap-2.5 font-medium">
            {reviewing ? (
                <span
                    aria-label={words.review.dot.value}
                    className="bg-app-tint absolute -start-3 size-1.5 rounded-full"
                />
            ) : null}
            <span className="hidden @sm:contents">
                {fee ? <FeeTile /> : <MerchantTile imageUrl={photoSrc(raw?.imageKey)} name={name} size="md" />}
            </span>
            <span className="flex min-w-0 flex-col">
                <span className="flex min-w-0 items-center gap-1">
                    <button
                        aria-current={selected ? "true" : undefined}
                        className="truncate text-start outline-none after:absolute after:inset-0 focus-visible:underline"
                        data-entry-opener={row.id}
                        onClick={() => (shared.selecting && !planned ? shared.onPick(row.id) : onOpen(row))}
                        type="button"
                    >
                        {name}
                    </button>
                    {raw?.receipt ? (
                        <HugeiconsIcon
                            aria-label={record.receiptOf({ merchant: name }).value}
                            className="text-muted-foreground shrink-0"
                            icon={Invoice01Icon}
                            size={14}
                        />
                    ) : null}
                    {(raw?.recurringType ?? 0) > 0 ? (
                        <HugeiconsIcon
                            aria-label={recurring.value}
                            className="text-muted-foreground shrink-0"
                            icon={RepeatIcon}
                            size={12}
                        />
                    ) : null}
                </span>
                <Caption
                    category={fee ? null : list.names.category(row.topId)}
                    day={row.day}
                    extra={{
                        account: list.names.account(row.accountId),
                        color: fee ? undefined : top?.color,
                        tags: rowTags.map((tag) => `#${tag.name}`).join(" "),
                    }}
                    planned={planned}
                    shared={shared}
                />
                {plan ? (
                    <span className="text-muted-foreground text-app-caption flex min-w-0 items-center gap-1 font-mono font-normal">
                        <HugeiconsIcon aria-hidden className="shrink-0" icon={Calendar02Icon} size={13} />
                        <span className="min-w-0 wrap-anywhere">
                            {installmentOf({ at: String(plan.at), of: String(plan.of) })}
                        </span>
                    </span>
                ) : null}
            </span>
        </span>
    );
}

function EntryRow({
    barAnimate,
    editing,
    picked,
    planned,
    row,
    selected,
    shared,
    tagFocused,
}: RowProps<FoldedRow & LedgerRow>) {
    const {
        authors,
        bulk,
        columns,
        date,
        inline,
        ledger,
        list,
        moneyGroups,
        numberLocale,
        onDelete,
        onEditMerchant,
        onEndEdit,
        onOpen,
        onPick,
        onStartEdit,
        onTagEscape,
        onTagFocus,
        words,
        writes,
    } = shared;
    const raw = list.catalog.transaction(row.id);
    const figure = figureOf(ledger, row);
    const name = list.names.merchant(row);
    const fee = row.feeFor !== null;
    const top = ledger.categories.get(row.topId);
    const reviewing = list.review.has(row.id);
    const rowTags = list.tagsOf(row.id);
    const cell = (column: Column): ReactNode => {
        switch (column) {
            case "account": {
                return <span className="block truncate">{list.names.account(row.accountId)}</span>;
            }
            case "amount": {
                const content = (
                    <span
                        className={cn(
                            "block min-w-0 text-end whitespace-nowrap",
                            row.income ? "text-app-income font-medium" : "text-app-spend font-medium",
                            planned && "underline decoration-dashed underline-offset-4"
                        )}
                    >
                        {figureText(
                            moneyGroups,
                            row.income ? figure.amount : -figure.amount,
                            ledger.currency,
                            row.income ? "always" : "auto"
                        )}
                        {raw?.currency && raw.currency !== ledger.currency ? (
                            <span className="text-muted-foreground text-app-caption block">
                                {figureText(moneyGroups, row.original, raw.currency)}
                            </span>
                        ) : null}
                    </span>
                );
                const draft = amountDraft(ledger, row, numberLocale);
                if (shared.selecting || draft === null) {
                    return content;
                }
                return (
                    <InlineCell
                        addon={draft.currency === ledger.currency ? null : draft.currency}
                        align="end"
                        code={draft.currency}
                        editing={editing === "amount"}
                        initial={draft.text}
                        label={words.inline.editAmount({ name }).value}
                        numeric
                        onCommit={(text) => inline.amount(row, text)}
                        onEnd={onEndEdit}
                        onStart={() => onStartEdit("amount", row.id)}
                    >
                        {content}
                    </InlineCell>
                );
            }
            case "category": {
                if (fee) {
                    return null;
                }
                if (shared.selecting) {
                    return (
                        <span className="block wrap-anywhere whitespace-normal">{list.names.category(row.topId)}</span>
                    );
                }
                return (
                    <CategoryPicker
                        color={top?.color}
                        label={list.names.category(row.topId)}
                        row={row}
                        uncategorized={row.topId === UNCATEGORIZED_ID}
                        writes={writes}
                    />
                );
            }
            case "date": {
                return planned ? words.upcoming.due({ day: dueDay(date, ledger.today, row.day) }) : date.day(row.day);
            }
            case "loggedBy": {
                return <AuthorCell authors={authors} row={row} />;
            }
            case "merchant": {
                return (
                    <MerchantCell
                        fee={fee}
                        name={name}
                        planned={planned}
                        raw={raw}
                        reviewing={reviewing}
                        row={row}
                        rowTags={rowTags}
                        selected={selected}
                        shared={shared}
                        top={top}
                    />
                );
            }
            case "notes": {
                return <span className={cn(MUTED, "block")}>{raw?.details ?? ""}</span>;
            }
            case "paidVia": {
                return <span className={cn(MUTED, "block")}>{raw?.paidVia ?? ""}</span>;
            }
            case "tags": {
                const content = (
                    <span className="text-muted-foreground text-app-caption flex min-w-0 gap-1.5 truncate">
                        {rowTags.map((tag) => (
                            <span key={tag.localId}>#{tag.name}</span>
                        ))}
                    </span>
                );
                if (shared.selecting || editableDoc(ledger.books, row.id) === undefined) {
                    return content;
                }
                return editing === "tags" ? (
                    <TagPicker
                        defaultOpen
                        editable
                        entryId={row.id}
                        onDismiss={onEndEdit}
                        onEscape={() => onTagEscape(row.id)}
                        triggerLabel={words.inline.editTags({ name }).value}
                    />
                ) : (
                    <CellButton
                        align="start"
                        autoFocus={tagFocused}
                        label={words.inline.editTags({ name }).value}
                        onFocus={() => onTagFocus(row.id)}
                        onStart={() => onStartEdit("tags", row.id)}
                    >
                        {content}
                    </CellButton>
                );
            }
            default: {
                return null;
            }
        }
    };
    return (
        <Table.Row
            aria-selected={planned ? selected : picked || selected}
            className={cn(ROW, planned && "bg-app-tint/5")}
            key={row.id}
        >
            {planned ? (
                <Table.Cell className={openCell(selected, barAnimate)} />
            ) : (
                <Table.Cell className={openCell(selected, barAnimate)}>
                    <Checkbox
                        aria-label={bulk.selectEntry({ name }).value}
                        checked={picked}
                        onCheckedChange={() => onPick(row.id)}
                    />
                </Table.Cell>
            )}
            {columns.map((column) => (
                <Table.Cell
                    align={column === "amount" ? "end" : "start"}
                    className={`${CELL} ${column === "date" || column === "amount" ? FIGURE : "max-w-0"} ${NARROW[column] ?? ""}`}
                    key={column}
                >
                    {cell(column)}
                </Table.Cell>
            ))}
            <Table.Cell className={`${CELL} relative z-1 hidden w-9 ps-0 @xl:table-cell`}>
                {shared.selecting ? null : (
                    <RowMenu
                        canEditMerchant={row.feeFor === null}
                        name={name}
                        onDelete={onDelete}
                        onEditMerchant={onEditMerchant}
                        onOpen={onOpen}
                        reviewing={reviewing}
                        row={row}
                        writes={writes}
                    />
                )}
            </Table.Cell>
        </Table.Row>
    );
}

function TransferRow({ barAnimate, picked, row, selected, shared }: RowProps<FoldedRow & LedgerTransfer>) {
    const {
        authors,
        bulk,
        columns,
        date,
        kind,
        ledger,
        list,
        moneyGroups,
        onDelete,
        onEditMerchant,
        onOpen,
        onPick,
        transfers,
        writes,
    } = shared;
    const { arrived } = figureOf(ledger, row);
    const fee = row.fees.length > 0 ? tally(ledger, [row]).out : null;
    const showSent = row.sentCurrency !== ledger.currency;
    const amount = (
        <span className="text-muted-foreground">
            {figureText(moneyGroups, row.amount, ledger.currency)}
            {showSent || arrived !== null ? (
                <span className="text-app-caption block">
                    {showSent ? figureText(moneyGroups, row.sent, row.sentCurrency) : null}
                    <span aria-hidden> → </span>
                    <span className="sr-only"> {shared.received} </span>
                    {figureText(moneyGroups, arrived ?? row.arrived, row.arrivedCurrency)}
                </span>
            ) : null}
            {fee === null ? null : (
                <span className={cn("text-app-caption block", transfers && "@xl:hidden")}>
                    {shared.words.columns.fee} {figureText(moneyGroups, fee, ledger.currency)}
                </span>
            )}
        </span>
    );
    const name = list.names.merchant(row);
    const note = [list.transferNote(row.id), authors.shared ? authors.labelOf(authors.authorOf(row)) : null]
        .filter((part): part is string => Boolean(part))
        .join(" · ");
    const toLook = list.catalog.account(row.toId);
    const tile = <TransferTile from={list.catalog.account(row.fromId)} to={toLook} />;
    const pickCell = (
        <Table.Cell className={openCell(selected, barAnimate)}>
            <Checkbox
                aria-label={bulk.selectEntry({ name }).value}
                checked={picked}
                onCheckedChange={() => onPick(row.id)}
            />
        </Table.Cell>
    );
    const menuCell = (
        <Table.Cell className={`${CELL} relative z-1 hidden w-9 ps-0 @xl:table-cell`}>
            {shared.selecting ? null : (
                <RowMenu
                    canEditMerchant={false}
                    name={name}
                    onDelete={onDelete}
                    onEditMerchant={onEditMerchant}
                    onOpen={onOpen}
                    reviewing={list.review.has(row.id)}
                    row={row}
                    writes={writes}
                />
            )}
        </Table.Cell>
    );
    if (!transfers) {
        const opener = (
            <button
                aria-current={selected ? "true" : undefined}
                className="truncate text-start outline-none after:absolute after:inset-0 focus-visible:underline"
                data-entry-opener={row.id}
                onClick={() => (shared.selecting ? shared.onPick(row.id) : onOpen(row))}
                type="button"
            >
                {name}
            </button>
        );
        const cells: Record<Column, ReactNode> = {
            account: <span className="block truncate">{list.names.account(row.fromId)}</span>,
            amount,
            category: <span className="text-muted-foreground">{kind.transfer}</span>,
            date: date.day(row.day),
            merchant: (
                <span className="flex min-w-0 items-center gap-3 font-medium">
                    <span className="hidden @sm:contents">{tile}</span>
                    <span className="flex min-w-0 flex-col">
                        {opener}
                        <Caption
                            category={kind.transfer}
                            day={row.day}
                            extra={{
                                account: list.names.account(row.fromId),
                                tags: list
                                    .tagsOf(row.id)
                                    .map((tag) => `#${tag.name}`)
                                    .join(" "),
                            }}
                            shared={shared}
                        />
                    </span>
                </span>
            ),
            loggedBy: <AuthorCell authors={authors} row={row} />,
            notes: <span className={cn(MUTED, "block")}>{list.transferNote(row.id)}</span>,
            paidVia: null,
            tags: null,
        };
        return (
            <Table.Row aria-selected={picked || selected} className={ROW} key={row.id}>
                {pickCell}
                {columns.map((column) => (
                    <Table.Cell
                        align={column === "amount" ? "end" : "start"}
                        className={`${CELL} ${column === "date" || column === "amount" ? FIGURE : "max-w-0"} ${NARROW[column] ?? ""}`}
                        key={column}
                    >
                        {cells[column]}
                    </Table.Cell>
                ))}
                {menuCell}
            </Table.Row>
        );
    }
    return (
        <Table.Row
            aria-selected={picked || selected}
            className={cn(ROW, "[&>td]:h-[65px]! in-data-[density=compact]:[&>td]:h-11!")}
            key={row.id}
        >
            {pickCell}
            <Table.Cell className="max-w-0 py-0!">
                <span className="flex min-w-0 items-center gap-2.5 font-medium">
                    <span className="hidden @sm:contents">{tile}</span>
                    <span className="flex min-w-0 flex-col">
                        <button
                            aria-current={selected ? "true" : undefined}
                            className="truncate text-start outline-none after:absolute after:inset-0 focus-visible:underline"
                            data-entry-opener={row.id}
                            onClick={() => (shared.selecting ? shared.onPick(row.id) : onOpen(row))}
                            type="button"
                        >
                            {list.names.account(row.fromId)}
                        </button>
                        <span className={`${CAPTION} wrap-anywhere whitespace-normal @3xl:hidden`}>
                            <span className="@xl:hidden">→ {list.names.account(row.toId)} · </span>
                            {date.day(row.day)}
                        </span>
                        {note === "" ? null : (
                            <span className={`${CAPTION} wrap-anywhere whitespace-normal`}>{note}</span>
                        )}
                    </span>
                </span>
            </Table.Cell>
            <Table.Cell className={`max-w-0 py-0! ${NARROW.to}`}>
                <span className="flex min-w-0 items-center gap-2.5 font-medium">
                    <span className="hidden @sm:contents">
                        {toLook ? <AccountTile account={toLook} size="md" /> : null}
                    </span>
                    <span className="truncate">{list.names.account(row.toId)}</span>
                </span>
            </Table.Cell>
            <Table.Cell className={`py-0! ${FIGURE} text-muted-foreground ${NARROW.date}`}>
                {date.day(row.day)}
            </Table.Cell>
            <Table.Cell align="end" className={`py-0! ${FIGURE}`}>
                <span className="@xl:hidden">{amount}</span>
                <span className="hidden @xl:inline">{figureText(moneyGroups, row.sent, row.sentCurrency)}</span>
            </Table.Cell>
            <Table.Cell align="end" className={`py-0! ${FIGURE} ${NARROW.received}`}>
                {figureText(moneyGroups, arrived ?? row.arrived, row.arrivedCurrency)}
            </Table.Cell>
            <Table.Cell align="end" className={`py-0! ${FIGURE} ${NARROW.fee}`}>
                {fee === null ? "" : figureText(moneyGroups, fee, ledger.currency)}
            </Table.Cell>
            {menuCell}
        </Table.Row>
    );
}

function DayRow({ count, day, net, shared }: { count: number; day: string; net: number; shared: TableShared }) {
    const { columns, date, ledger, moneyGroups, words } = shared;
    const netColumn = columns.includes("amount") ? "amount" : columns.at(-1);
    return (
        <Table.Row
            className={cn(
                "bg-app-hover hover:bg-app-hover [&>td]:h-9! [&>td]:py-1! [&>th]:h-9! [&>th]:py-1!",
                columns.includes("date") && "@3xl:hidden"
            )}
        >
            {/* The label spans the pick and merchant columns the way an entry's two cells do. */}
            <Table.Head className="h-auto py-2 whitespace-normal" colSpan={2} scope="row">
                <span className="text-app-body text-app-ink flex flex-wrap items-baseline gap-x-2 font-semibold wrap-anywhere">
                    <span>{date.weekdayLong(day)}</span>
                    <span className="text-muted-foreground text-app-caption font-normal">
                        {count === 1 ? words.group.entry : words.group.entries({ count: String(count) })}
                    </span>
                </span>
            </Table.Head>
            {columns.map((column) => {
                if (column === "merchant") {
                    return null;
                }
                if (column === netColumn) {
                    return (
                        <Table.Cell
                            align="end"
                            className={cn(
                                FIGURE,
                                NARROW[column] ?? "",
                                net > 0 && "text-app-income",
                                net < 0 && "text-app-spend"
                            )}
                            key={column}
                        >
                            {figureText(moneyGroups, net, ledger.currency, "always")}
                        </Table.Cell>
                    );
                }
                return <Table.Cell className={`max-w-0 ${NARROW[column] ?? ""}`} key={column} />;
            })}
            <Table.Cell className={`${CELL} hidden w-9 ps-0 @xl:table-cell`} />
        </Table.Row>
    );
}

type SharedInput = Omit<
    TableShared,
    | "bulk"
    | "columns"
    | "date"
    | "installmentOf"
    | "kind"
    | "ledger"
    | "moneyGroups"
    | "numberLocale"
    | "plans"
    | "received"
    | "recurring"
    | "sent"
    | "words"
>;

// A hook, so its result gets its own cache: built inline, the compiler folded it into the table's scope and remade it
// on every keystroke, which re-rendered every row.
function useTableShared(input: SharedInput): TableShared {
    const { authors, layout, transfers } = input;
    const { ledger } = useDashboard();
    const words = useIntlayer("dashboard-ledger");
    const { bulk, detail, installmentOf, kind, recurring } = useIntlayer("dashboard-transactions");
    const { moneyGroups } = useDisplayFormat();
    const date = useDateFormat();
    const numberLocale = useNumberLocale();
    const plans = installmentTags(ledger.books);
    const columns = transfers
        ? []
        : ENTRY_COLUMNS.filter(
              (column) => column === "merchant" || (layout.shown(column) && (column !== "loggedBy" || authors.shared))
          );
    return {
        ...input,
        bulk,
        columns,
        date,
        installmentOf,
        kind,
        ledger,
        moneyGroups,
        numberLocale,
        plans,
        received: detail.received,
        sent: detail.sent,
        recurring,
        words,
    };
}

export function LedgerTable({
    authors,
    editing,
    empty,
    grouped = false,
    inline,
    label,
    layout,
    list,
    listed,
    onDelete,
    onEditMerchant,
    onEndEdit,
    onOpen,
    onStartEdit,
    onTagEscape,
    onTagFocus,
    onUpcomingChange,
    pagination,
    picked,
    picking,
    rows,
    selected,
    tagFocus,
    transfers,
    upcoming = NO_ROWS,
    upcomingExpanded,
    writes,
}: LedgerTableProps) {
    const shared = useTableShared({
        selecting: picked.size > 0,
        authors,
        grouped,
        inline,
        layout,
        list,
        onDelete,
        onEditMerchant,
        onEndEdit,
        onOpen,
        onPick: picking.onPick,
        onStartEdit,
        onTagEscape,
        onTagFocus,
        transfers,
        writes,
    });
    // A row selected on the first paint keeps a still bar; only a later selection grows one.
    const [bar, setBar] = useState({ animate: false, id: selected });
    if (bar.id !== selected) {
        setBar({ animate: true, id: selected });
    }
    const { pageSelect } = useIntlayer("dashboard-transaction-actions");
    const { columns, ledger, words } = shared;
    const rowNode = (row: FoldedRow, planned: boolean) => {
        const props = {
            barAnimate: selected === row.id && bar.animate,
            editing: editing?.id === row.id ? editing.field : null,
            picked: picked.has(row.id),
            planned,
            selected: selected === row.id,
            shared,
            tagFocused: tagFocus === row.id,
        };
        return "fromId" in row ? (
            <TransferRow key={row.id} {...props} row={row} />
        ) : (
            <EntryRow key={row.id} {...props} row={row} />
        );
    };
    const runs = grouped ? dayRunsOf(ledger, rows, listed) : null;
    const heads: readonly { align: "end" | "start"; key: HeadKey; name: ReactNode }[] = transfers
        ? [
              { align: "start", key: "from", name: words.columns.from },
              { align: "start", key: "to", name: words.columns.to },
              { align: "start", key: "date", name: words.columns.date },
              { align: "end", key: "sent", name: shared.sent },
              { align: "end", key: "received", name: shared.received },
              { align: "end", key: "fee", name: words.columns.fee },
          ]
        : columns.map((column) => ({
              align: column === "amount" ? "end" : "start",
              key: column,
              name: words.columns[column],
          }));
    const emptyColumns: readonly EmptyColumn[] = [
        { bar: "hidden", className: PICK },
        ...heads.map((head) => {
            const lead = head.key === "merchant" || head.key === "from";
            let barWidth = "w-24";
            if (lead) {
                barWidth = "w-40";
            } else if (head.align === "end") {
                barWidth = "w-20";
            }
            return {
                align: head.align,
                bar: barWidth,
                className: `${WIDTHS[head.key] ?? ""} ${NARROW[head.key] ?? ""}`,
                lead,
            };
        }),
        { bar: "w-6", className: "w-10" },
    ];
    return (
        <div className="rounded-app-lg bg-card flex min-w-0 flex-1 flex-col overflow-clip border">
            <Table
                aria-label={label}
                className="@xl:table-fixed @max-xl:[&_td]:px-1.5! @max-xl:[&_td]:py-1.5! @max-xl:[&_th]:px-1.5! @max-xl:[&_wbr]:hidden"
                containerClassName="overflow-visible"
                density={layout.density}
                framed
            >
                <Table.Header className="hidden @xl:table-header-group">
                    <Table.Row>
                        <Table.Head className={`${PICK} ${HEAD}`}>
                            <Checkbox
                                aria-label={pageSelect.value}
                                title={pageSelect.value}
                                disabled={rows.length === 0}
                                checked={picking.all}
                                indeterminate={!picking.all && picking.some}
                                onCheckedChange={picking.onPickAll}
                            />
                        </Table.Head>
                        {heads.map((head) => (
                            <Table.Head
                                align={head.align}
                                className={`${HEAD} ${head.key === "date" && upcoming.length > 0 ? "w-36" : (WIDTHS[head.key] ?? "")} ${NARROW[head.key] ?? ""}`}
                                key={head.key}
                            >
                                {head.name}
                            </Table.Head>
                        ))}
                        <Table.Head className={`${HEAD} hidden w-9 @xl:table-cell`} />
                    </Table.Row>
                </Table.Header>
                <Table.Body>
                    {empty && rows.length === 0 && upcoming.length === 0 ? (
                        <Empty columns={emptyColumns} kind="list" {...empty} />
                    ) : null}
                    {transfers || upcoming.length === 0 ? null : (
                        <Table.Row className="bg-app-hover hover:bg-app-hover">
                            <Table.Cell className="py-0!" colSpan={2}>
                                <button
                                    aria-expanded={upcomingExpanded}
                                    className="text-app-label flex w-full min-w-0 flex-wrap items-center gap-x-2 py-2 text-start whitespace-normal"
                                    onClick={() => onUpcomingChange(!upcomingExpanded)}
                                    title={upcomingExpanded ? words.upcoming.hide.value : words.upcoming.show.value}
                                    type="button"
                                >
                                    <HugeiconsIcon
                                        aria-hidden
                                        className={`text-muted-foreground shrink-0 transition-transform ${upcomingExpanded ? "rotate-180" : ""}`}
                                        icon={ArrowDown01Icon}
                                        size={14}
                                        strokeWidth={2}
                                    />
                                    <span className="font-semibold">{words.upcoming.title}</span>
                                    <span className="text-muted-foreground font-mono tabular-nums">
                                        {upcoming.length}
                                    </span>
                                    <span className="text-muted-foreground text-app-caption">
                                        {words.upcoming.notCounted}
                                    </span>
                                </button>
                            </Table.Cell>
                        </Table.Row>
                    )}
                    {transfers || !upcomingExpanded ? null : upcoming.map((row) => rowNode(row, true))}
                    {runs === null
                        ? rows.map((row) => rowNode(row, false))
                        : runs.flatMap((run, index) => [
                              <DayRow
                                  count={run.count}
                                  day={run.day}
                                  key={`day-${run.day}-${index}`}
                                  net={run.net}
                                  shared={shared}
                              />,
                              ...run.rows.map((row) => rowNode(row, false)),
                          ])}
                </Table.Body>
            </Table>
            {pagination}
        </div>
    );
}

const NARROW: Partial<Record<HeadKey, string>> = {
    account: "hidden @4xl:table-cell",
    category: "hidden @xl:table-cell",
    loggedBy: "hidden @5xl:table-cell",
    date: "hidden @3xl:table-cell",
    fee: "hidden @xl:table-cell",
    notes: "hidden @7xl:table-cell",
    paidVia: "hidden @7xl:table-cell",
    received: "hidden @xl:table-cell",
    tags: "hidden @5xl:table-cell",
    to: "hidden @xl:table-cell",
};

const WIDTHS: Partial<Record<HeadKey, string>> = {
    account: "w-[16%]",
    amount: "w-[30%] @xl:w-[14%]",
    category: "w-[19%]",
    date: "w-[11%]",
    fee: "w-24",
    loggedBy: "w-32",
    notes: "w-48",
    paidVia: "w-32",
    received: "w-[30%] @xl:w-[14%]",
    sent: "w-[30%] @xl:w-[14%]",
    tags: "w-[10%]",
};
