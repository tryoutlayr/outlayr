import ArrowDataTransferHorizontalIcon from "@hugeicons/core-free-icons/ArrowDataTransferHorizontalIcon";
import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import CoinsDollarIcon from "@hugeicons/core-free-icons/CoinsDollarIcon";
import Delete02Icon from "@hugeicons/core-free-icons/Delete02Icon";
import HashtagIcon from "@hugeicons/core-free-icons/HashtagIcon";
import Invoice01Icon from "@hugeicons/core-free-icons/Invoice01Icon";
import Tag01Icon from "@hugeicons/core-free-icons/Tag01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { placed } from "@outlayr/money/ledger-log";
import { isoDay } from "@outlayr/money/ledger-zone";
import { useLayoutMirror, useOnChange, useOnMount, useTimers } from "@outlayr/shared/lifecycle";
import { useHotkeys } from "@tanstack/react-hotkeys";
import { useMatch } from "@tanstack/react-router";
import { Button } from "panelui-web/button";
import { useRef, useState } from "react";
import type { ComponentProps, ReactNode, RefObject } from "react";
import { useIntlayer, useLocale } from "react-intlayer";
import { toast } from "sonner";

import { MoreIcon } from "#nav-icons";
import { useAccountFlows } from "@/components/dashboard/accounts/flows";
import { ChangingMoney } from "@/components/dashboard/changing-money";
import { download } from "@/components/dashboard/download";
import { LeftOutNote } from "@/components/dashboard/left-out-note";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { setPaletteOpen } from "@/components/dashboard/shell/palette-open";
import { StatusBars } from "@/components/dashboard/shell/status-bars";
import { Button as AppButton } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { flowInside, flowMotion } from "@/components/ui/flow-motion";
import { Kbd } from "@/components/ui/kbd";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import { periodOf } from "@/lib/dashboard-series-period";
import { useNumberLocale } from "@/lib/exchange-locale";
import { compactMoney, widestMoney } from "@/lib/ledger";
import { useDisplayFormat, useMetaValue } from "@/lib/ledger-settings";
import { photoSrc } from "@/lib/photo-src";
import { authorBucket, FORMER_AUTHORS } from "@/lib/profile-authors";
import { useProfileMembers } from "@/lib/profile-sharing";
import { cn } from "@/lib/utils";

import { SelectionDock, Steady } from "../floating-bar";
import { useDateFormat, usePeriodTitle } from "../home/format";
import { figureOf } from "../home/rows";
import type { FoldedRow } from "../home/rows";
import { useDocked } from "../insights/use-wide";
import { BatchBar } from "./batch-bar";
import type { SelectionAction } from "./bulk-actions";
import { BulkActions } from "./bulk-actions-lazy";
import { useLayout } from "./columns";
import { emptyOf } from "./empty-state";
import { EntryDraftPane, EntryDraftSheet } from "./entry-draft-lazy";
import { handPaneFocus } from "./entry-pane-shell";
import { EntryDetail, EntrySheet } from "./entry-sheet";
import { ExpenseWeek } from "./expense-week";
import type { ExportOptions } from "./export-dialog";
import { ExportDialog } from "./export-dialog-lazy";
import { FilterPanel, useAmountLabel } from "./filter-row";
import type { PickOption } from "./filter-row";
import { LedgerList } from "./ledger-list";
import { ListToolbar } from "./list-toolbar";
import { MerchantDialog } from "./merchant-dialog-lazy";
import { MerchantGroups, useMerchantView } from "./merchant-groups";
import type { MerchantView } from "./merchant-groups";
import { csvOf, exportLines, inTab, pageOf, queryRows, rowOf, tabCounts, tally } from "./model";
import { NO_TAG } from "./options";
import type { Sort, Tab } from "./options";
import { TransactionsHeader } from "./page-bar";
import { usePeriodChoice } from "./period-chip";
import { QueueBarTitle, QueueDone, QueueKeys, useReviewQueue } from "./review-queue";
import type { QueueChromeProps, ReviewQueue } from "./review-queue";
import { useRowWrites } from "./row-actions";
import { RuleDialog } from "./rule-dialog-lazy";
import { appliedPatch, useSavedViews, viewParams } from "./saved-views";
import type { SavedView } from "./saved-views";
import { merchantParam, pageQueryOf, patched } from "./search";
import type { PageQuery, PageSearch, SearchPatch } from "./search";
import { SelectionScope } from "./selection-scope";
import { createSplitMotion } from "./split-motion";
import { useDeleteEntries } from "./use-delete";
import { useEntryAuthors } from "./use-entry-authors";
import type { EntryAuthors } from "./use-entry-authors";
import { useHandler } from "./use-handler";
import { useLedgerList } from "./use-ledger-list";
import type { LedgerList as LedgerListModel, ListParams } from "./use-ledger-list";
import { useScreenPalette } from "./use-screen-palette";
import type { ViewDialog } from "./view-dialogs";
import { ViewDialogs } from "./view-dialogs-lazy";
import { viewMotion } from "./view-motion";
import { useTabNames } from "./view-tabs";

const PAGE_SIZE = 15;
const NO_ROWS: readonly FoldedRow[] = [];

const CLEARED: SearchPatch = {
    batch: null,
    entry: null,
    group: null,
    accounts: null,
    by: null,
    category: null,
    from: null,
    max: null,
    merchant: null,
    min: null,
    period: null,
    q: null,
    span: null,
    tags: null,
    to: null,
    view: null,
};

function browseOrder(
    merchants: MerchantView | null,
    rows: readonly FoldedRow[],
    upcoming: readonly FoldedRow[],
    expanded: boolean
) {
    if (merchants) {
        return merchants.order;
    }
    return expanded ? [...upcoming, ...rows] : rows;
}

const groupsByDay = (sort: Sort) => sort === "newest" || sort === "oldest";

const contentKeyOf = (byMerchant: boolean, viewId: string | null, tab: Tab) =>
    byMerchant ? "merchant" : (viewId ?? tab);

function panelOf(byMerchant: boolean, docked: boolean, selected: FoldedRow | null, drafting: boolean, setup: boolean) {
    const inspector = docked && (drafting || (!byMerchant && selected !== null));
    const split = inspector && !setup;
    return {
        inspector,
        sheetRow: inspector ? null : selected,
        split,
        listClass: cn("flex min-h-0 min-w-0 flex-col xl:group-data-split/desk:pe-4", inspector && setup && "hidden"),
    };
}

const showsWeek = (query: PageQuery, byMerchant: boolean) =>
    !byMerchant && query.batch === undefined && (query.tab === "all" || query.tab === "expenses");

const showsSetup = (fresh: boolean, query: PageQuery, count: number, view: SavedView | null) =>
    fresh && query.tab === "all" && !query.q && !filteredView(count, query) && !view;

const authorOf = (authors: EntryAuthors, selected: FoldedRow | null) =>
    selected && authors.shared ? authors.labelOf(authors.authorOf(selected)) : null;

const isFresh = (ledger: Ledger) =>
    ledger.rows.length === 0 && ledger.transfers.length === 0 && ledger.upcoming.length === 0;

function latestActivityDay(ledger: Ledger) {
    let latest: string | null = null;
    for (const row of ledger.rows) {
        if (row.at <= ledger.now && (latest === null || row.day > latest)) {
            latest = row.day;
        }
    }
    for (const row of ledger.transfers) {
        if (row.at <= ledger.now && (latest === null || row.day > latest)) {
            latest = row.day;
        }
    }
    return latest;
}

const FILTER_PATCH: SearchPatch = {
    accounts: null,
    batch: null,
    by: null,
    category: null,
    max: null,
    merchant: null,
    min: null,
    tags: null,
};

const filteredView = (appliedCount: number, query: PageQuery) => appliedCount > 0 || query.batch !== undefined;

const missingBatch = (query: PageQuery, list: LedgerListModel) =>
    query.batch !== undefined && !list.batchOf(query.batch);

const reviewAcrossDates = (ledger: Ledger, list: LedgerListModel) => (ledger.opening === null ? list.review.size : 0);

function latestMonthOf(
    latestDay: string | null,
    ledger: Ledger,
    title: (period: ReturnType<typeof periodOf>) => string
) {
    if (latestDay === null) {
        return null;
    }
    return title(periodOf(latestDay.slice(0, 7), ledger.firstDayOfMonth));
}

function backToMonthOf(latestDay: string | null, currentKey: string): SearchPatch | null {
    if (latestDay === null) {
        return null;
    }
    const key = latestDay.slice(0, 7);
    return { from: null, period: key === currentKey ? null : key, span: null, to: null };
}

const paneHolds = (element: Element | null) => element?.closest("[data-entry-pane]") != null;

function reviewSelectorOf(docked: boolean, focus: (id: string) => void, select: (id: string) => void) {
    return (id: string) => {
        if (docked) {
            focus(id);
        }
        select(id);
    };
}

const listParamsOf = (query: PageQuery, accounts: readonly string[], categories: readonly string[]): ListParams => ({
    accounts,
    batch: query.batch,
    categories,
    custom: query.custom,
    max: query.max,
    merchants: query.merchants,
    min: query.min,
    q: query.q,
    sort: query.sort,
    span: query.span,
    tags: query.tags,
});

/** Queues list only their own entries, so the "outside this view" row has nothing to point at there. */
const outsideOf = (selected: FoldedRow | null, index: number, queuing: boolean): selected is FoldedRow =>
    selected !== null && index < 0 && !queuing;

/** A link from home can name an entry outside these filters; it still opens. */
const selectedOf = (
    entry: string | undefined,
    browsed: readonly FoldedRow[],
    at: number,
    ledger: Ledger,
    text: (row: FoldedRow) => string
): FoldedRow | null => {
    if (entry === undefined) {
        return null;
    }
    const found = browsed[at];
    if (found) {
        return found;
    }
    const listed = queryRows(
        ledger,
        {
            accounts: [],
            categories: [],
            max: null,
            min: null,
            q: "",
            range: null,
            sort: "newest",
            type: undefined,
        },
        text
    ).find((row) => row.id === entry);
    return listed ?? rowOf({ rows: ledger.upcoming, transfers: [] }, entry);
};

const byAuthor = (rows: readonly FoldedRow[], query: PageQuery, authors: EntryAuthors) => {
    if (query.loggedBy.length === 0) {
        return rows;
    }
    return rows.filter((row) => {
        const author = authors.authorOf(row);
        return author !== null && query.loggedBy.includes(author);
    });
};

const upcomingRowsOf = (query: PageQuery, params: ListParams, list: LedgerListModel, authors: EntryAuthors) => {
    if (query.batch !== undefined) {
        return [];
    }
    const { tab } = query;
    if (tab !== "all" && tab !== "expenses" && tab !== "income") {
        return [];
    }
    const matched = byAuthor(list.upcoming(params), query, authors);
    return matched.filter((row) => inTab(tab, row, list.review));
};

const tagOptionsOf = (rows: readonly FoldedRow[], list: LedgerListModel, noTag: string): PickOption[] => {
    const uses = new Map<string, number>();
    let untagged = 0;
    for (const row of rows) {
        const tags = list.tagsOf(row.id);
        untagged += tags.length === 0 ? 1 : 0;
        for (const tag of tags) {
            uses.set(tag.localId, (uses.get(tag.localId) ?? 0) + 1);
        }
    }
    return [
        ...list.tags.map((tag) => ({ count: uses.get(tag.localId) ?? 0, id: tag.localId, name: tag.name })),
        { count: untagged, id: NO_TAG, name: noTag },
    ];
};

// Keep alternatives available after the first pick so a second choice can widen the result.
function otherMerchantRows(
    query: PageQuery,
    params: ListParams,
    list: LedgerListModel,
    authors: EntryAuthors,
    byMerchant: boolean
) {
    const scope = { ...params, merchants: [] };
    const rows = byAuthor(list.rows(scope), query, authors).filter((row) => inTab(query.tab, row, list.review));
    return byMerchant ? rows : [...rows, ...upcomingRowsOf(query, scope, list, authors)];
}

const merchantOptionsOf = (rows: readonly FoldedRow[], list: LedgerListModel): PickOption[] => {
    const seen = new Map<string, PickOption>();
    for (const row of rows) {
        if (!("fromId" in row) && row.feeFor === null && row.note.trim()) {
            const name = row.note.trim();
            const key = name.toLocaleLowerCase();
            const known = seen.get(key);
            seen.set(key, {
                count: (known?.count ?? 0) + 1,
                id: known?.id ?? name,
                imageUrl: known?.imageUrl ?? photoSrc(list.catalog.transaction(row.id)?.imageKey),
                name: known?.name ?? name,
            });
        }
    }
    return [...seen.values()].toSorted((left, right) => right.count - left.count);
};

const personOptionsOf = (
    rows: readonly FoldedRow[],
    authors: EntryAuthors,
    you: string,
    unknown: string
): PickOption[] => {
    const byPerson = new Map<string, number>();
    for (const row of rows) {
        const author = authors.authorOf(row);
        if (author !== null) {
            byPerson.set(author, (byPerson.get(author) ?? 0) + 1);
        }
    }
    return authors.people.map((person) => ({
        count: byPerson.get(person.id) ?? 0,
        id: person.id,
        name: person.id === authors.viewerId ? you : (person.name ?? unknown),
    }));
};

const viewCountsOf = (views: readonly SavedView[], list: LedgerListModel, authors: EntryAuthors) =>
    new Map(
        views.map((each) => {
            const scoped = pageQueryOf(patched({}, appliedPatch(each)));
            const accounts = each.params.accounts?.split(",") ?? [];
            const categories = each.params.category?.split(",") ?? [];
            const rows = list.rows(listParamsOf(scoped, accounts, categories), "saved");
            const matched = byAuthor(rows, scoped, authors).filter((row) => inTab(scoped.tab, row, list.review));
            return [each.id, matched.length];
        })
    );

function queueStateOf(tab: Tab) {
    const reviewing = tab === "review";
    const uncategorizing = tab === "uncategorized";
    return {
        kind: reviewing ? ("review" as const) : ("uncategorized" as const),
        queuing: reviewing || uncategorizing,
        reviewing,
    };
}

function queueLabelOf(reviewing: boolean, reviewLabel: string, uncategorizedLabel: string) {
    return reviewing ? reviewLabel : uncategorizedLabel;
}

function queueChromeOf(
    queuing: boolean,
    queue: ReviewQueue,
    kind: "review" | "uncategorized",
    label: string,
    onExit: () => void,
    question: QueueChromeProps["question"]
): QueueChromeProps | undefined {
    if (!queuing) {
        return undefined;
    }
    return {
        busy: queue.busy,
        done: queue.done,
        empty: queue.empty,
        kind,
        label,
        onCategorize: queue.categorize,
        onCategoryCreated: queue.categoryCreated,
        onExit,
        onPrimary: queue.review,
        onReviewSkipped: queue.reviewSkipped,
        onSkip: queue.skip,
        position: queue.done ? queue.total : queue.position,
        question,
        skippedCount: queue.skippedCount,
        total: queue.total,
    };
}

/** Keyed per tab and view. Rows rise in only after the swap's dissolve: a swapped list may still be filling. */
function RowsSurface({ children, className }: { children: ReactNode; className: string }) {
    const [settled, setSettled] = useState(false);
    const timers = useTimers();
    useOnMount(() => {
        // The first paint skips the dissolve, so animationend may never come; settle once it would have ended.
        timers.after(300, () => setSettled(true));
    });
    return (
        <div
            className={className}
            data-ledger-rows
            data-motion="dissolve"
            data-rows-enter={settled ? "" : undefined}
            onAnimationEnd={(event) => {
                if (event.target === event.currentTarget) {
                    setSettled(true);
                }
            }}
        >
            {children}
        </div>
    );
}

function queueDoneOf(queuing: boolean, queue: ReviewQueue, label: string, onExit: () => void) {
    if (!queuing || !queue.done) {
        return null;
    }
    return (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-motion="dissolve">
            <div className="flex min-h-[54px] shrink-0 items-center gap-2 border-b">
                <QueueBarTitle label={label} position={queue.total} total={queue.total} />
            </div>
            <div className="grid min-h-0 flex-1 place-items-center overflow-y-auto py-6">
                <QueueDone
                    empty={queue.empty}
                    onExit={onExit}
                    onReviewSkipped={queue.reviewSkipped}
                    skipped={queue.skippedCount}
                />
            </div>
        </div>
    );
}

function pickSelectedRow(
    queuing: boolean,
    docked: boolean,
    hasEntry: boolean,
    active: FoldedRow | undefined,
    plain: FoldedRow | null
): FoldedRow | null {
    if (!queuing) {
        return plain;
    }
    return docked || hasEntry ? (active ?? null) : null;
}

function detailStepOf(queuing: boolean, queue: ReviewQueue, step: (by: 1 | -1) => void) {
    return (by: 1 | -1) => {
        if (!queuing) {
            step(by);
            return;
        }
        if (by === 1) {
            queue.next();
        } else {
            queue.previous();
        }
    };
}

function queueSheetOf(queuing: boolean, docked: boolean, hasEntry: boolean, active: FoldedRow | undefined) {
    if (!queuing || docked || !hasEntry) {
        return { open: undefined, row: null };
    }
    return { open: true, row: active ?? null };
}

interface AppliedInput {
    amountLabel: (query: PageQuery) => string;
    authors: EntryAuthors;
    filters: { accounts: readonly string[]; categories: readonly string[] };
    list: LedgerListModel;
    query: PageQuery;
    sharing: ReturnType<typeof useIntlayer<"profile-sharing">>;
    words: ReturnType<typeof useIntlayer<"dashboard-ledger">>;
}

const appliedOf = ({ amountLabel, authors, filters, list, query, sharing, words }: AppliedInput) => {
    const chips: { key: string; label: string; patch: SearchPatch }[] = [];
    for (const id of filters.accounts) {
        const rest = filters.accounts.filter((each) => each !== id);
        chips.push({ key: `a${id}`, label: list.names.account(id), patch: { accounts: rest.join(",") || null } });
    }
    for (const id of filters.categories) {
        const rest = filters.categories.filter((each) => each !== id);
        chips.push({ key: `c${id}`, label: list.names.category(id), patch: { category: rest.join(",") || null } });
    }
    for (const id of query.tags) {
        const name =
            id === NO_TAG ? words.filters.noTag.value : `#${list.tags.find((tag) => tag.localId === id)?.name ?? ""}`;
        chips.push({
            key: `t${id}`,
            label: name,
            patch: { tags: query.tags.filter((each) => each !== id).join(",") || null },
        });
    }
    for (const name of query.merchants) {
        chips.push({
            key: `m${name}`,
            label: name,
            patch: { merchant: merchantParam(query.merchants.filter((each) => each !== name)) },
        });
    }
    for (const id of query.loggedBy) {
        const person = authors.people.find((each) => each.id === id);
        chips.push({
            key: `p${id}`,
            label: id === authors.viewerId ? sharing.you.value : (person?.name ?? sharing.memberUnknown.value),
            patch: { by: query.loggedBy.filter((each) => each !== id).join(",") || null },
        });
    }
    if (query.min !== null || query.max !== null) {
        chips.push({ key: "amount", label: amountLabel(query), patch: { max: null, min: null } });
    }
    return chips;
};

interface SplitsInput {
    authors: EntryAuthors;
    formerMembers: string;
    ledger: Ledger;
    rows: readonly FoldedRow[];
    transfers: boolean;
    unknown: string;
    you: string;
}

const splitsOf = ({ authors, formerMembers, ledger, rows, transfers, unknown, you }: SplitsInput) => {
    if (!authors.shared || transfers) {
        return [];
    }
    const memberIds = new Set(authors.people.map((person) => person.id));
    const totals = new Map<string, { count: number; total: number }>();
    for (const row of rows) {
        if ("fromId" in row) {
            continue;
        }
        const id = authorBucket(authors.authorOf(row), memberIds);
        if (id === null) {
            continue;
        }
        const figure = figureOf(ledger, row);
        const known = totals.get(id) ?? { count: 0, total: 0 };
        totals.set(id, {
            count: known.count + 1,
            total: known.total + (row.income ? figure.amount : -figure.amount),
        });
    }
    const people = authors.people.flatMap((person) => {
        const known = totals.get(person.id);
        if (known === undefined || known.count === 0) {
            return [];
        }
        return [
            {
                id: person.id,
                label: person.id === authors.viewerId ? you : (person.name ?? unknown),
                total: known.total,
            },
        ];
    });
    const former = totals.get(FORMER_AUTHORS);
    return former ? [...people, { id: FORMER_AUTHORS, label: formerMembers, total: former.total }] : people;
};

function AppliedFilters({
    chips,
    clearLabel,
    onClearAll,
    onRemove,
}: {
    chips: readonly { key: string; label: string; patch: SearchPatch }[];
    clearLabel: string;
    onClearAll: () => void;
    onRemove: (patch: SearchPatch) => void;
}) {
    if (chips.length === 0) {
        return null;
    }
    return (
        <div className="flex flex-wrap items-center gap-x-1 gap-y-1">
            {chips.map((chip) => (
                <button
                    aria-label={`${chip.label} ×`}
                    className="text-app-label text-app-ink border-app-rule bg-app-input hover:bg-app-hover focus-visible:ring-app-tint inline-flex h-7 max-w-full items-center gap-1.5 rounded-full border px-2.5 font-medium whitespace-nowrap outline-none focus-visible:ring-2"
                    key={chip.key}
                    onClick={() => onRemove(chip.patch)}
                    type="button"
                >
                    <span className="min-w-0 truncate">{chip.label}</span>
                    <HugeiconsIcon
                        aria-hidden
                        className="text-muted-foreground shrink-0"
                        icon={Cancel01Icon}
                        size={12}
                        strokeWidth={2}
                    />
                </button>
            ))}
            <Button
                className="text-app-tint text-app-label h-7 px-1.5 font-medium hover:bg-transparent"
                onClick={onClearAll}
                size="sm"
                variant="ghost"
            >
                {clearLabel}
            </Button>
        </div>
    );
}

function OutsideNotice({
    index,
    label,
    onShow,
    queuing,
    row,
}: {
    index: number;
    label: ReactNode;
    onShow: (row: FoldedRow) => void;
    queuing: boolean;
    row: FoldedRow | null;
}) {
    const { showDay } = useIntlayer("dashboard-transaction-actions");
    if (!outsideOf(row, index, queuing)) {
        return null;
    }
    return (
        <div className="text-app-label flex items-center justify-between gap-2 border-t py-1">
            {label}
            <Button onClick={() => onShow(row)} size="sm" variant="ghost">
                {showDay}
            </Button>
        </div>
    );
}

function BatchHeader({
    accountName,
    batchId,
    batchOf,
    fallbackName,
    offsetAt,
    onClear,
}: {
    accountName: (id: string) => string;
    batchId: string | undefined;
    batchOf: (id: string) =>
        | {
              accountIds: readonly string[];
              at: number;
              entryIds: readonly string[];
              name: string;
              transferIds: readonly string[];
          }
        | undefined;
    fallbackName: string;
    offsetAt: (at: number) => number;
    onClear: () => void;
}) {
    const date = useDateFormat();
    const batch = batchId === undefined ? null : (batchOf(batchId) ?? null);
    if (batch === null) {
        return null;
    }
    return (
        <BatchBar
            accounts={batch.accountIds
                .map(accountName)
                .filter((name) => name !== "")
                .join(", ")}
            count={batch.entryIds.length + batch.transferIds.length}
            date={date.full(isoDay(batch.at, offsetAt(batch.at)))}
            name={batch.name || fallbackName}
            onClear={onClear}
        />
    );
}

function Figure({ children, label, tone = "" }: { children: ReactNode; label: ReactNode; tone?: string }) {
    return (
        <span className="inline-flex max-w-full flex-wrap items-baseline gap-x-2 wrap-anywhere">
            <span className="text-muted-foreground text-app-label">{label}</span>
            <span
                className={`text-app-label max-w-full overflow-x-auto font-mono font-medium whitespace-nowrap tabular-nums ${tone}`}
            >
                {children}
            </span>
        </span>
    );
}

type DetailProps = ComponentProps<typeof EntryDetail>;
type SheetProps = ComponentProps<typeof EntrySheet>;

const splitMotion = createSplitMotion();

/** The list, and beside it the open entry. */
function Desk({ children, docked, split }: { children: ReactNode; docked: boolean; split: boolean }) {
    useLayoutMirror([split], ([open]) => {
        splitMotion.to(open, docked);
        return undefined;
    });
    return (
        <div
            className="group/desk relative grid min-h-0 min-w-0 flex-1 grid-cols-1 xl:data-split:grid-cols-[399px_minmax(0,1fr)]"
            data-split={split ? "" : undefined}
            ref={splitMotion.grid}
        >
            {children}
        </div>
    );
}

function DeskDock({
    drafting,
    draftIncome,
    onCloseDraft,
    onCreatedDraft,
    ...detail
}: DetailProps & {
    drafting: boolean;
    draftIncome: boolean;
    onCloseDraft: () => void;
    onCreatedDraft: (id: string) => void;
}) {
    return (
        <aside
            className="hidden min-h-0 min-w-0 flex-col overflow-hidden group-data-split/desk:border-s xl:flex xl:ps-6"
            ref={splitMotion.dock}
        >
            {drafting ? (
                <EntryDraftPane initialIncome={draftIncome} onClose={onCloseDraft} onCreated={onCreatedDraft} />
            ) : (
                <EntryDetail {...detail} />
            )}
        </aside>
    );
}

function DeskSheet({
    docked,
    drafting,
    draftIncome,
    onCloseDraft,
    onCreatedDraft,
    ...sheet
}: SheetProps & {
    docked: boolean;
    drafting: boolean;
    draftIncome: boolean;
    onCloseDraft: () => void;
    onCreatedDraft: (id: string) => void;
}) {
    const open = drafting && !docked;
    // The draft stays mounted while it slides away, and each opening starts a fresh one.
    const [draft, setDraft] = useState({ id: 0, open: false, present: false });
    if (draft.open !== open) {
        setDraft({ id: open ? draft.id + 1 : draft.id, open, present: true });
    }
    return (
        <>
            <EntrySheet {...sheet} open={open ? false : sheet.open} />
            {draft.present ? (
                <EntryDraftSheet
                    initialIncome={draftIncome}
                    key={draft.id}
                    onClose={onCloseDraft}
                    onCreated={onCreatedDraft}
                    onExited={() => setDraft((last) => (last.open ? last : { ...last, present: false }))}
                    open={open}
                />
            ) : null}
        </>
    );
}

/** The longest total that fits beside the buttons of a phone's selection bar. */
const PHONE_NET_LIMIT = 14;

const SELECTION_BUTTON =
    "hover:bg-app-hover focus-visible:outline-app-tint aria-expanded:bg-app-hover flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full px-3 outline-offset-[-2px] focus-visible:outline-2 max-[24.3rem]:min-w-10 max-[24.3rem]:px-0 max-[23.4rem]:min-w-9";

function SelectionBar({
    count,
    net,
    onClear,
    onAction,
    action,
    more,
    shortNet,
    widest,
}: {
    count: number;
    net: string;
    onClear: () => void;
    onAction: (action: SelectionAction | null) => void;
    action: SelectionAction | null;
    more: RefObject<HTMLButtonElement | null>;
    shortNet: string | null;
    widest: { count: number; net: string };
}) {
    const { bulk } = useIntlayer("dashboard-transactions");
    const words = useIntlayer("dashboard-ledger");
    const buttons = [
        { step: "category", icon: Tag01Icon, label: words.filters.category.value },
        { step: "tag", icon: HashtagIcon, label: words.filters.tag.value },
        { step: "delete", icon: Delete02Icon, label: bulk.delete.value },
        { step: "main", icon: MoreIcon, label: words.page.more.value },
    ] as const;
    return (
        <SelectionDock
            className="bottom-[calc(var(--app-dock-floor)+1.5rem)] xl:bottom-16"
            open={count > 0}
            spacerClassName="xl:h-0"
        >
            <fieldset
                aria-label={words.selection.actions.value}
                className="text-app-label text-app-ink flex w-max max-w-full min-w-0 items-center gap-0.5 rounded-full p-1 font-medium whitespace-nowrap max-sm:w-[calc(100vw-2rem)]"
            >
                <button
                    aria-label={bulk.clear.value}
                    className={cn(SELECTION_BUTTON, "px-0")}
                    onClick={onClear}
                    title={`${bulk.clear.value} (Esc)`}
                    type="button"
                >
                    <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={2} />
                </button>
                <output className="max-sm:text-app-caption flex min-w-0 flex-1 flex-col tabular-nums sm:flex-row sm:items-baseline sm:gap-3 sm:pe-2">
                    <Steady widest={String(bulk.selected({ count: String(widest.count) }))}>
                        {bulk.selected({ count: String(count) })}
                    </Steady>
                    <Steady className="dash-figure text-muted-foreground sm:shrink-0" widest={widest.net}>
                        <span className={cn(shortNet && "max-sm:hidden")}>{net}</span>
                        {shortNet ? <span className="sm:hidden">{shortNet}</span> : null}
                    </Steady>
                </output>
                {buttons.map(({ step, icon, label }) => (
                    <button
                        aria-expanded={action?.step === step}
                        aria-haspopup="dialog"
                        aria-label={label}
                        // A 320 px screen has no room for the total beside five buttons, and More also adds tags.
                        className={cn(SELECTION_BUTTON, step === "tag" && "max-[21.9rem]:hidden")}
                        key={step}
                        onClick={(event) =>
                            onAction(action?.step === step ? null : { step, anchor: event.currentTarget })
                        }
                        ref={step === "main" ? more : undefined}
                        title={step === "main" ? `${label} (⌘K)` : label}
                        type="button"
                    >
                        <HugeiconsIcon icon={icon} size={18} strokeWidth={1.8} />
                        {step === "main" ? (
                            <Kbd className="max-lg:hidden">⌘K</Kbd>
                        ) : (
                            <span className="@max-[44rem]:hidden">{label}</span>
                        )}
                    </button>
                ))}
            </fieldset>
        </SelectionDock>
    );
}

interface TransactionsScreenProps {
    search: PageSearch;
    setSearch: (patch: SearchPatch, options?: { replace?: boolean }) => void;
}

interface KeysProps {
    onClear: () => void;
    onOpen: () => void;
    onPick: () => void;
    onStep: (by: 1 | -1) => void;
    searchField: RefObject<HTMLInputElement | null>;
    surface: RefObject<HTMLElement | null>;
}

const LIST_KEY_OPTIONS = { ignoreDefaultPrevented: true, ignoreInputs: true } as const;

/** List and detail keys only act while focus is in this screen or on the page body; overlays pause them. */
function Keys({ onClear, onOpen, onPick, onStep, searchField, surface }: KeysProps) {
    const when = useHandler((event: KeyboardEvent, run: () => void) => {
        const { target } = event;
        if (
            target instanceof Element &&
            (target.closest("[data-quick-expense]") ||
                (target.closest("button") && (event.key === " " || event.key === "Enter")))
        ) {
            return;
        }
        if (
            target === document.body ||
            target === document.documentElement ||
            (target instanceof Node && surface.current?.contains(target) === true)
        ) {
            if (event.key === "/" || event.key === " ") {
                event.preventDefault();
            }
            run();
        }
    });
    const slash = useHandler((event: KeyboardEvent) => when(event, () => searchField.current?.focus()));
    const next = useHandler((event: KeyboardEvent) => when(event, () => onStep(1)));
    const previous = useHandler((event: KeyboardEvent) => when(event, () => onStep(-1)));
    const open = useHandler((event: KeyboardEvent) => when(event, onOpen));
    const pick = useHandler((event: KeyboardEvent) => when(event, onPick));
    const clear = useHandler((event: KeyboardEvent) => when(event, onClear));
    useHotkeys(
        [
            { callback: slash, hotkey: "/" },
            { callback: next, hotkey: "J" },
            { callback: previous, hotkey: "K" },
            { callback: open, hotkey: "Enter" },
            { callback: pick, hotkey: "Space" },
            { callback: clear, hotkey: "Escape" },
        ],
        LIST_KEY_OPTIONS
    );
    return null;
}

function ClearKey({ onClear }: { onClear: () => void }) {
    useHotkeys([{ callback: onClear, hotkey: "Escape" }], LIST_KEY_OPTIONS);
    return null;
}

function positionOf<Label extends ReactNode>(
    index: number,
    total: number,
    label: (values: { at: string; total: string }) => Label
): Label | undefined {
    return index === -1 ? undefined : label({ at: String(index + 1), total: String(total) });
}

export function TransactionsScreen({ search, setSearch }: TransactionsScreenProps) {
    const { filters, ledger } = useDashboard();
    const words = useIntlayer("dashboard-ledger");
    const actions = useIntlayer("dashboard-transaction-actions");
    const legacy = useIntlayer("dashboard-transactions");
    const reviewDesk = useIntlayer("dashboard-review-desk");
    const sharing = useIntlayer("profile-sharing");
    const { add } = useIntlayer("dashboard");
    const { open } = useAccountFlows();
    const { locale } = useLocale();
    const date = useDateFormat();
    const periodTitle = usePeriodTitle(ledger.firstDayOfMonth, filters.currentKey);
    const { money } = useDisplayFormat();
    const numberLocale = useNumberLocale();
    const amountsHidden = useMetaValue("hideAmounts") === "true";
    const amountLabel = useAmountLabel();
    const docked = useDocked();
    const searchField = useRef<HTMLInputElement>(null);
    const surface = useRef<HTMLElement>(null);
    const loaded = useMatch({ from: "/_account/_app", select: (match) => match.loaderData, shouldThrow: false });
    const saved = useSavedViews();
    const list = useLedgerList(loaded?.userId, search.batch, saved.views);
    const members = useProfileMembers(loaded?.profileId ?? null);
    const authors = useEntryAuthors(list, members, loaded?.userId ?? null);
    const layout = useLayout();
    const writes = useRowWrites();
    const tabNames = useTabNames();
    const deleteEntries = useDeleteEntries();
    const period = usePeriodChoice(search);
    const { query } = period;
    const transfers = query.tab === "transfers";
    const [merchantFor, setMerchantFor] = useState<string | null>(null);
    const [merchantSaves, setMerchantSaves] = useState(0);
    // Nothing is paged until the reader asks; a mismatch with the current filters is page one.
    const [paging, setPaging] = useState<{ key: string | null; page: number }>({ key: null, page: 0 });
    const [focusedId, setFocusedId] = useState<string | null>(null);
    const [focusRequest, setFocusRequest] = useState<{ id: string; still?: boolean; to: "pane" | "row" } | null>(null);
    const [exporting, setExporting] = useState<"all" | "selected" | null>(null);
    const [upcomingExpanded, setUpcomingExpanded] = useState(false);
    const [reviewDirty, setReviewDirty] = useState(false);
    const [reviewBatch, setReviewBatch] = useState<readonly string[] | null>(null);
    const [pickedIds, setPickedIds] = useState<ReadonlySet<string>>(new Set());
    const [selectionAction, setAction] = useState<SelectionAction | null>(null);
    const lastPick = useRef<string | null>(null);
    const [drafting, setDrafting] = useState(false);
    const [draftIncome, setDraftIncome] = useState(false);
    const [entryRule, setEntryRule] = useState<FoldedRow | null>(null);
    const [editAllRequest, setEditAllRequest] = useState(0);
    const [categoryRequest, setCategoryRequest] = useState(0);
    const [dialog, setDialog] = useState<ViewDialog | null>(null);
    const actionsAnchor = useRef<HTMLButtonElement>(null);
    const draftFocus = useRef<HTMLElement | null>(null);

    const closeDraft = useHandler(() => {
        setDrafting(false);
        const target = draftFocus.current;
        draftFocus.current = null;
        if (target?.isConnected) {
            target.focus();
        }
    });
    const openDraft = useHandler((income: boolean) => {
        draftFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        setDraftIncome(income);
        setDrafting(true);
    });
    const openAdd = useHandler(() => {
        if (transfers) {
            open({ kind: "transfer" });
            return;
        }
        openDraft(query.tab === "income");
    });
    const openDraftIncome = useHandler(() => openDraft(true));
    const createdDraft = useHandler((id: string) => {
        setFocusedId(id);
        setSearch({ entry: id }, { replace: true });
    });
    const clearPicked = useHandler(() => {
        const id = lastPick.current;
        if (id) {
            setFocusRequest({ id, still: true, to: "row" });
        }
        lastPick.current = null;
        setAction(null);
        setPickedIds(new Set());
    });
    const deleteSelected = useHandler((row: FoldedRow) => {
        setSearch({ entry: null });
        deleteEntries([row.id]);
    });
    useLayoutMirror([focusRequest], () => {
        if (focusRequest === null) {
            return undefined;
        }
        if (focusRequest.to === "pane") {
            handPaneFocus();
            // Transfer and read-only bodies have no focusable pane; under a sheet, the sheet itself holds focus.
            const pane =
                document.querySelector<HTMLElement>("[data-entry-pane][tabindex]") ??
                document.querySelector<HTMLElement>("[data-entry-sheet]");
            pane?.focus({ preventScroll: true });
            return undefined;
        }
        const openers = [
            ...(surface.current?.querySelectorAll<HTMLElement>("[data-entry-opener]:not([inert] *)") ?? []),
        ];
        const target = openers.find((each) => each.dataset.entryOpener === focusRequest.id);
        if (focusRequest.still) {
            // The last checked row can be scrolled away, on another page, deleted, or replaced by the finished queue.
            const headerEnd = document.querySelector(".dash-mobile-bar")?.getBoundingClientRect().bottom ?? 0;
            const tabs = document.querySelector("[data-phone-tabs]")?.getBoundingClientRect();
            const pageEnd = tabs?.height ? tabs.top : window.innerHeight;
            const inView = openers.filter((each) => {
                const { bottom, top } = each.getBoundingClientRect();
                const rowsBox = each.closest("[data-ledger-rows]")?.getBoundingClientRect();
                return (
                    top >= Math.max(headerEnd, rowsBox?.top ?? 0) &&
                    bottom <= Math.min(pageEnd, rowsBox?.bottom ?? pageEnd)
                );
            });
            const shown = inView.find((each) => each === target) ?? inView[0];
            (shown ?? surface.current?.querySelector<HTMLElement>("button"))?.focus({ preventScroll: true });
            return undefined;
        }
        target?.focus();
        return undefined;
    });

    const { kind: queueKind, queuing, reviewing } = queueStateOf(query.tab);
    const byMerchant = search.group === "merchant" && query.tab === "expenses";
    const filterKey = JSON.stringify([filters.period.key, query, filters.accounts, filters.categories, byMerchant]);
    const [scope, setScope] = useState(filterKey);
    if (scope !== filterKey) {
        setScope(filterKey);
        setPickedIds(new Set());
        setAction(null);
        setUpcomingExpanded(false);
        setReviewDirty(false);
        setReviewBatch(null);
        setExporting(null);
    }
    const selectReview = reviewSelectorOf(
        docked,
        (id) => {
            setFocusedId(id);
            // The pane remounts for the next entry; focus follows it there so Enter keeps reviewing.
            setFocusRequest({ id, to: paneHolds(document.activeElement) ? "pane" : "row" });
        },
        (id) => setSearch({ entry: id }, { replace: true })
    );
    const resumeReview = useHandler((id: string) => {
        if (reviewing) {
            selectReview(id);
        }
    });

    useOnChange([filterKey, pickedIds.size], ([key], [previous, count]) => {
        if (key !== previous && count > 0) {
            toast(<span>{actions.selectChanged.value}</span>);
        }
    });

    // Keep large derivations below the last hook so the compiler can cache them.
    const params = listParamsOf(query, filters.accounts, filters.categories);
    const queried = list.rows(params);
    const all = byAuthor(queried, query, authors);
    const { questions } = list;
    const filed = all.filter((row) => inTab(query.tab, row, list.review));
    const rows = questions.withHeld(filed, reviewing);
    const queue = useReviewQueue({
        activeId: search.entry,
        dirty: reviewDirty,
        kind: queueKind,
        onCategorize: (row, categoryId) => {
            if (!("fromId" in row)) {
                writes.categorize(row, categoryId);
            }
        },
        onDirtyChange: setReviewDirty,
        onExit: () => onTab("all"),
        onReview: (id, draft) => writes.reviewed([id], () => resumeReview(id), draft),
        onSelect: selectReview,
        passKey: filterKey,
        rows,
    });
    const queueLabel = queueLabelOf(reviewing, words.review.tag.value, words.tabs.uncategorized.value);
    const queueChrome = queueChromeOf(
        queuing,
        queue,
        queueKind,
        queueLabel,
        () => onTab("all"),
        questions.askAbout(queue.active ?? null, queue.answered, writes.reviewed)
    );
    const merchants = useMerchantView(byMerchant, rows, list, filterKey, search.entry);
    const upcomingRows = byMerchant ? NO_ROWS : upcomingRowsOf(query, params, list, authors);
    const page = pageOf(rows.length, paging.key === filterKey ? paging.page : 0, PAGE_SIZE);
    const shown = rows.slice(page.first, page.last);
    const goTo = (next: number) => {
        setPaging({ key: filterKey, page: next });
    };
    const visibleUpcoming = upcomingExpanded || upcomingRows.some((row) => row.id === search.entry);
    const browsed = browseOrder(merchants, rows, upcomingRows, visibleUpcoming);
    const selectedIndex = search.entry === undefined ? -1 : browsed.findIndex((row) => row.id === search.entry);
    const position = positionOf(selectedIndex, browsed.length, legacy.detail.position);
    const selected = pickSelectedRow(
        queuing,
        docked,
        search.entry !== undefined,
        queue.active,
        selectedOf(search.entry, browsed, selectedIndex, ledger, list.text)
    );
    const pick = useHandler((id: string, range = false) => {
        if (questions.isHeld(id)) {
            return;
        }
        const anchor = lastPick.current;
        const start = range && anchor && pickedIds.has(anchor) ? rows.findIndex((row) => row.id === anchor) : -1;
        const end = start < 0 ? -1 : rows.findIndex((row) => row.id === id);
        const next = new Set(pickedIds);
        if (start >= 0 && end >= 0) {
            for (const row of rows.slice(Math.min(start, end), Math.max(start, end) + 1)) {
                if (!questions.isHeld(row.id)) {
                    next.add(row.id);
                }
            }
        } else {
            lastPick.current = id;
            if (!next.delete(id)) {
                next.add(id);
            }
        }
        setAction(null);
        setPickedIds(next);
    });
    const openSelectionActions = useHandler(() => {
        const anchor = actionsAnchor.current;
        if (anchor) {
            setAction({ step: "main", anchor });
        }
    });
    const openEntryCategory = useHandler(() => setCategoryRequest((request) => request + 1));
    const reviewEntry = useHandler(() => {
        if (selected !== null && !("fromId" in selected)) {
            writes.reviewed([selected.id]);
        }
    });
    const ruleEntry = useHandler(() => {
        if (selected !== null) {
            setEntryRule(selected);
        }
    });
    const editAllEntry = useHandler(() => setEditAllRequest((request) => request + 1));
    const removeEntry = useHandler(() => {
        if (selected !== null) {
            deleteSelected(selected);
        }
    });
    useScreenPalette({
        docked,
        ledger,
        list,
        onCategory: openEntryCategory,
        onDelete: removeEntry,
        onEditAll: editAllEntry,
        onOpenSelection: openSelectionActions,
        onReview: reviewEntry,
        onRule: ruleEntry,
        pickedCount: pickedIds.size,
        selected: questions.entryOnly(selected),
    });
    const step = (by: 1 | -1) => {
        // Nothing open: J starts at the first row the list shows, K at its first overall row.
        let index = selectedIndex + by;
        if (selectedIndex === -1) {
            const firstId = merchants?.shown[0]?.rows[0]?.id ?? shown[0]?.id;
            const shownFirst = browsed.findIndex((row) => row.id === firstId);
            const first = visibleUpcoming && upcomingRows.length > 0 && page.page === 0 ? 0 : shownFirst;
            index = by === 1 ? first : 0;
        }
        const next = browsed[index];
        if (!next) {
            return;
        }
        // Stepping onto an entry the list doesn't show moves to its page; a row already on screen stays put.
        const at = rows.findIndex((row) => row.id === next.id);
        // Upcoming entries only render on the first page.
        const onScreen = at === -1 ? page.page === 0 : shown.some((row) => row.id === next.id);
        if (!merchants && !onScreen) {
            goTo(at === -1 ? 0 : Math.floor(at / PAGE_SIZE));
        }
        setFocusedId(next.id);
        // Under a sheet the list is out of focus reach; a focused row there would take Space and Tab.
        setFocusRequest({ id: next.id, to: docked ? "row" : "pane" });
        setSearch({ entry: next.id }, { replace: true });
    };
    const openRow = (row: FoldedRow) => {
        setFocusedId(row.id);
        setSearch({ entry: row.id });
    };
    const clearKeys = () => {
        if (pickedIds.size > 0) {
            clearPicked();
            return;
        }
        if (search.entry !== undefined) {
            setSearch({ entry: null });
        }
    };
    const openFocused = () => {
        const found =
            (focusedId === null ? undefined : browsed.find((row) => row.id === focusedId)) ??
            (focusedId === null ? undefined : shown.find((row) => row.id === focusedId));
        if (found) {
            openRow(found);
        }
    };
    const pickFocused = () => {
        const id = focusedId ?? selected?.id ?? null;
        if (id !== null) {
            pick(id);
        }
    };

    const filtering = (patch: SearchPatch, options?: { replace?: boolean }) => {
        const next: SearchPatch = { ...patch, entry: null, view: null };
        if ("type" in patch && !("group" in patch)) {
            next.group = null;
        }
        setSearch(next, options);
    };
    const onTab = (tab: Tab) => filtering({ type: tab === "all" ? null : tab });
    const allReview = () => setSearch({ ...CLEARED, span: "all", type: "review" });
    const exitReview = () => onTab("all");
    const onView = (each: SavedView) => {
        if (each.layout) {
            layout.apply(each.layout);
        }
        setSearch({ ...appliedPatch(each), entry: null });
    };

    const view = saved.views.find((each) => each.id === search.view) ?? null;
    const grouped = groupsByDay(query.sort);
    const listedCounts = tabCounts(all, list.review);
    const counts = { ...listedCounts, review: listedCounts.review + questions.heldCount };
    const viewCounts = viewCountsOf(saved.views, list, authors);

    const tagOptions = tagOptionsOf(all, list, words.filters.noTag.value);
    const merchantOptions = merchantOptionsOf(
        query.merchants.length === 0
            ? [...rows, ...upcomingRows]
            : otherMerchantRows(query, params, list, authors, byMerchant),
        list
    );
    const personOptions = personOptionsOf(queried, authors, sharing.you.value, sharing.memberUnknown.value);

    const applied = appliedOf({ amountLabel, authors, filters, list, query, sharing, words });

    const exportCsv = (exportRows: readonly FoldedRow[], { tagsAndNotes }: ExportOptions) => {
        const header = [
            legacy.csv.date.value,
            legacy.csv.merchant.value,
            legacy.csv.category.value,
            legacy.csv.account.value,
            legacy.csv.type.value,
            legacy.csv.amount.value,
            legacy.csv.currency.value,
            legacy.csv.inMain({ currency: ledger.currency }).value,
            ...(tagsAndNotes ? [legacy.csv.tags.value, legacy.csv.notes.value] : []),
        ];
        const exported = exportLines(ledger, exportRows, {
            account: list.names.account,
            category: (row) => (row.feeFor === null ? list.names.category(row.topId) : ""),
            currency: (row) => {
                const raw = list.catalog.transaction(row.id);
                return raw ? placed(raw, ledger.currency, null) : { amount: row.original, currency: ledger.currency };
            },
            kind: {
                expense: legacy.kind.expense.value,
                fee: legacy.kind.fee.value,
                income: legacy.kind.income.value,
                transfer: legacy.kind.transfer.value,
            },
            extra: tagsAndNotes
                ? (row) =>
                      "fromId" in row
                          ? ["", list.transferNote(row.id)]
                          : [
                                list
                                    .tagsOf(row.id)
                                    .map((tag) => `#${tag.name}`)
                                    .join(" "),
                                list.catalog.transaction(row.id)?.details ?? "",
                            ]
                : undefined,
            merchant: list.names.merchant,
        });
        download(`${legacy.exportFile.value}-${ledger.today}.csv`, csvOf([header, ...exported]));
    };

    const fresh = isFresh(ledger);
    const setup = showsSetup(fresh, query, applied.length, view);
    const latestDay = latestActivityDay(ledger);
    const totals = tally(ledger, rows);
    const splits = splitsOf({
        authors,
        formerMembers: sharing.formerMembers.value,
        ledger,
        rows,
        transfers,
        unknown: sharing.memberUnknown.value,
        you: sharing.you.value,
    });
    const perPerson = splits.length > 0;
    const cash = (value: number, sign: "always" | "auto" = "auto") => money(value, ledger.currency, sign);
    const roll = (value: number, sign: "always" | "auto" = "auto") => (
        <ChangingMoney currency={ledger.currency} sign={sign} value={value} />
    );
    const moves = rows.flatMap((row) => ("fromId" in row ? [row] : []));
    const moved = moves.reduce((sum, move) => sum + move.amount, 0);
    const fees = moves.reduce((sum, move) => sum + move.fees.reduce((each, fee) => each + fee.amount, 0), 0);
    // Always a list, so that a figure keeps its element when the rows run out or come back.
    const footerZeroes = () => {
        if (transfers) {
            return [];
        }
        const spent = (
            <Figure key="spent" label={words.footer.spent} tone={query.tab === "all" ? "text-app-spend" : undefined}>
                {roll(0)}
            </Figure>
        );
        const income = (
            <Figure key="income" label={words.tabs.income} tone="text-app-income">
                {roll(0)}
            </Figure>
        );
        if (query.tab === "expenses") {
            return [spent];
        }
        if (query.tab === "income") {
            return [income];
        }
        return [
            income,
            spent,
            <Figure key="net" label={words.footer.net}>
                {roll(0)}
            </Figure>,
        ];
    };
    const footerFigures = () => {
        if (transfers) {
            const routes = new Map<string, { count: number; from: string; to: string }>();
            const net = new Map<string, number>();
            for (const move of moves) {
                const key = `${move.fromId}>${move.toId}`;
                const known = routes.get(key);
                routes.set(key, { count: (known?.count ?? 0) + 1, from: move.fromId, to: move.toId });
                net.set(move.toId, (net.get(move.toId) ?? 0) + move.amount);
                net.set(move.fromId, (net.get(move.fromId) ?? 0) - move.amount);
            }
            const [top] = [...routes.values()].toSorted((left, right) => right.count - left.count);
            const [into] = [...net.entries()].toSorted((left, right) => right[1] - left[1]);
            return [
                top ? (
                    <span className="flex flex-wrap gap-2" key="route">
                        {words.kpi.route}
                        <span className="text-foreground font-medium wrap-anywhere">
                            {words.transferName({
                                from: list.names.account(top.from),
                                to: list.names.account(top.to),
                            })}
                        </span>
                    </span>
                ) : null,
                into ? (
                    <Figure
                        key="into"
                        label={words.kpi.netInto({ account: list.names.account(into[0]) })}
                        tone={into[1] < 0 ? "text-app-spend" : "text-app-income"}
                    >
                        {roll(into[1], "always")}
                    </Figure>
                ) : null,
            ];
        }
        const income = (
            <Figure key="income" label={words.tabs.income} tone="text-app-income">
                {roll(totals.in, "always")}
            </Figure>
        );
        if (query.tab === "expenses") {
            return [
                <Figure key="spent" label={words.footer.spent}>
                    {roll(totals.out)}
                </Figure>,
            ];
        }
        if (query.tab === "income") {
            return [income];
        }
        return [
            income,
            <Figure key="spent" label={words.footer.spent} tone="text-app-spend">
                {roll(-totals.out, "always")}
            </Figure>,
            <Figure
                key="net"
                label={words.footer.net}
                tone={totals.in < totals.out ? "text-app-spend" : "text-app-income"}
            >
                {roll(totals.in - totals.out, "always")}
            </Figure>,
        ];
    };

    const kpis = () => {
        if (!transfers || moves.length === 0) {
            return null;
        }
        const cell =
            "@container flex min-w-0 flex-col gap-2 rounded-app-lg border bg-card px-2.5 py-2.5 @sm:px-4 @sm:py-3.5";
        const label = "text-muted-foreground text-app-label flex min-w-0 items-center gap-2 wrap-anywhere";
        const value = "text-app-figure @max-sm:text-app-title font-mono font-medium tabular-nums wrap-anywhere";
        // Below 36rem (@xl) the tab menu already shows the transfer count, so the third tile would repeat it.
        return (
            <div
                className="grid min-w-0 shrink-0 grid-cols-2 gap-2 @sm:gap-3.5 @[36rem]:grid-cols-3"
                data-flow-in
                data-parts
            >
                <div className={cell}>
                    <span className={label}>
                        <HugeiconsIcon
                            className="shrink-0"
                            icon={ArrowDataTransferHorizontalIcon}
                            size={15}
                            strokeWidth={1.6}
                        />
                        {words.kpi.moved}
                    </span>
                    <span className={value}>{cash(moved)}</span>
                </div>
                <div className={cell}>
                    <span className={label}>
                        <HugeiconsIcon className="shrink-0" icon={CoinsDollarIcon} size={15} strokeWidth={1.6} />
                        {words.kpi.fees}
                    </span>
                    <span className={value}>{cash(fees)}</span>
                </div>
                <div className={`${cell} @max-xl:hidden`}>
                    <span className={label}>
                        <HugeiconsIcon className="shrink-0" icon={Invoice01Icon} size={15} strokeWidth={1.6} />
                        {words.tabs.transfers}
                    </span>
                    <span className={value}>{count(moves.length)}</span>
                </div>
            </div>
        );
    };

    const emptyContent = emptyOf({
        actions,
        add,
        allReview,
        allReviewCount: reviewAcrossDates(ledger, list),
        locale,
        batchMissing: missingBatch(query, list),
        clearFilters: () => filtering(FILTER_PATCH),
        dayLabel: date.day,
        filtered: filteredView(applied.length, query),
        fresh,
        latestDay,
        latestMonthLabel: latestMonthOf(latestDay, ledger, periodTitle),
        legacy,
        onAdd: openAdd,
        onAddIncome: openDraftIncome,
        onAll: exitReview,
        onBackToMonth: () => {
            const patch = backToMonthOf(latestDay, filters.currentKey);
            if (patch) {
                filtering(patch);
            }
        },
        onClearSearch: () => filtering({ q: null }),
        onSearchAll: () => filtering({ from: null, period: null, span: "all", to: null }),
        periodLabel: period.label,
        query,
        reviewDesk,
        reviewing,
        transfers,
        words,
    });

    const picked = filed.filter((row) => pickedIds.has(row.id));
    const selectionTotals = tally(ledger, picked);
    const selectionNet = amountsHidden ? "•••" : cash(selectionTotals.in - selectionTotals.out, "always");
    const exportRows = exporting === "selected" ? picked : filed;
    const exportTotals = exporting === "selected" ? selectionTotals : totals;
    const reviewIds = reviewing ? questions.unasked(rows) : [];
    const count = (value: number) => value.toLocaleString(locale);
    const activeFilters =
        filters.accounts.length +
        filters.categories.length +
        query.tags.length +
        query.loggedBy.length +
        query.merchants.length +
        (query.min === null && query.max === null ? 0 : 1);

    const results = () => {
        if (setup) {
            return null;
        }
        if (merchants && rows.length > 0) {
            return (
                <MerchantGroups
                    data={merchants}
                    key={filterKey}
                    list={list}
                    onDismiss={() => setSearch({ entry: null }, { replace: true })}
                    onOpen={openRow}
                    onShowEntries={(name) => filtering({ group: null, merchant: merchantParam([name]) })}
                    onToggleMerchant={() => filtering({ group: null })}
                    selected={selected?.id ?? null}
                />
            );
        }
        const queueRows = queuing ? queue.displayRows : shown;
        return (
            <LedgerList
                besideDetail={docked && !drafting}
                empty={emptyContent}
                grouped={queuing ? false : grouped}
                hideReview={queuing}
                label={words.page.title.value}
                leavingId={queuing ? queue.leavingId : null}
                leavingToken={queue.leavingToken}
                listed={queuing ? queue.displayRows : rows}
                list={list}
                onFocusRow={setFocusedId}
                onLeaveEnd={queue.clearLeaving}
                onLeaveStart={queue.leaveStarted}
                onOpen={openRow}
                onPick={pick}
                onUpcomingChange={setUpcomingExpanded}
                picked={pickedIds}
                queue={queuing}
                rows={queueRows}
                scopeKey={filterKey}
                selected={selected?.id ?? null}
                transfers={transfers}
                upcoming={queuing || page.page !== 0 ? NO_ROWS : upcomingRows}
                upcomingExpanded={visibleUpcoming}
            />
        );
    };
    const saveView = () => {
        const followsMonth = !query.span && !query.custom.from && !query.custom.to;
        const labels = [tabNames[query.tab], followsMonth ? actions.currentPeriod.value : period.label];
        if (query.q.trim() !== "") {
            labels.push(`“${query.q.trim()}”`);
        }
        setDialog({ filters: [...new Set([...labels, ...applied.map((chip) => chip.label)])], kind: "save" });
    };
    const toolbar = () => (
        <ListToolbar
            activeFilters={activeFilters}
            byMerchant={merchants}
            matches={rows.length}
            query={query}
            renderFilters={(close) => filtersPanel(close)}
            searchField={searchField}
            setSearch={filtering}
        />
    );
    const filtersPanel = (close: () => void) => (
        <FilterPanel
            by={query.loggedBy}
            byMerchant={merchants !== null}
            merchants={merchantOptions}
            onByMerchantChange={(enabled) =>
                filtering(enabled ? { group: "merchant", type: "expenses" } : { group: null })
            }
            onDone={close}
            people={personOptions}
            query={query}
            setSearch={filtering}
            tags={tagOptions}
            transfers={transfers}
        />
    );
    const notices = () => (
        <>
            <LeftOutNote count={filed.flatMap((row) => [row, ...row.fees]).filter((row) => row.unvalued).length} />
            {reviewing && ledger.opening === null && rows.length > 0 && list.review.size > rows.length ? (
                <div className="px-0.5">
                    <Button onClick={allReview} size="sm" variant="link">
                        {actions.allReview} <span className="font-mono tabular-nums">{count(list.review.size)}</span>
                    </Button>
                </div>
            ) : null}
            <AppliedFilters
                chips={applied}
                clearLabel={words.filters.clearAll.value}
                onClearAll={() =>
                    filtering({
                        batch: null,
                        accounts: null,
                        by: null,
                        category: null,
                        max: null,
                        merchant: null,
                        min: null,
                        tags: null,
                    })
                }
                onRemove={(patch) => filtering(patch)}
            />
            <OutsideNotice
                index={selectedIndex}
                label={actions.outside}
                onShow={(row) =>
                    setSearch({
                        ...CLEARED,
                        entry: row.id,
                        from: row.day,
                        to: row.day,
                        type: null,
                    })
                }
                queuing={queuing}
                row={selected}
            />
        </>
    );
    const footer = () => {
        if (setup || queuing || byMerchant || (rows.length === 0 && transfers)) {
            return null;
        }
        return (
            <footer
                className="text-app-label flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-t pt-2 pb-1 xl:h-11 xl:min-h-0 xl:py-0"
                data-page-footer
                ref={flowInside}
            >
                {rows.length > 0 ? (
                    <>
                        <div className="flex items-center gap-2" data-flow-group>
                            <Steady
                                className="text-muted-foreground text-app-caption font-mono"
                                widest={
                                    words.footer.range({
                                        first: count(rows.length),
                                        last: count(rows.length),
                                        total: count(rows.length),
                                    }).value
                                }
                            >
                                {words.footer.range({
                                    first: count(page.first + 1),
                                    last: count(page.last),
                                    total: count(rows.length),
                                })}
                            </Steady>
                            {page.pages > 1 ? (
                                <span className="flex items-center gap-1">
                                    <AppButton
                                        aria-label={words.footer.previous.value}
                                        className="text-muted-foreground size-7"
                                        disabled={page.page === 0}
                                        onClick={() => goTo(page.page - 1)}
                                        size="icon-sm"
                                        type="button"
                                        variant="ghost"
                                    >
                                        <HugeiconsIcon icon={ArrowLeft01Icon} size={16} strokeWidth={2} />
                                    </AppButton>
                                    <AppButton
                                        aria-label={words.footer.next.value}
                                        className="text-muted-foreground size-7"
                                        disabled={page.page === page.pages - 1}
                                        onClick={() => goTo(page.page + 1)}
                                        size="icon-sm"
                                        type="button"
                                        variant="ghost"
                                    >
                                        <HugeiconsIcon icon={ArrowRight01Icon} size={16} strokeWidth={2} />
                                    </AppButton>
                                </span>
                            ) : null}
                        </div>
                        <span aria-hidden className="bg-border mx-1 hidden h-4 w-px sm:block" />
                        <span className="text-muted-foreground hidden items-center gap-1.5 sm:flex">
                            {words.columns.select}
                            <Kbd>Space</Kbd>
                        </span>
                    </>
                ) : null}
                {/* Another tab's figures replace these as a set, or one would glide over another that fades. */}
                <div className="ms-auto flex flex-wrap items-center gap-x-4 gap-y-1" data-flow-group key={query.tab}>
                    {!amountsHidden && (rows.length === 0 ? footerZeroes() : footerFigures())}
                    {perPerson && !amountsHidden
                        ? splits.map((split) => (
                              <Figure
                                  key={split.id}
                                  label={split.label}
                                  tone={split.total < 0 ? "text-app-spend" : "text-app-income"}
                              >
                                  {roll(split.total, "always")}
                              </Figure>
                          ))
                        : null}
                </div>
            </footer>
        );
    };
    const actionDialogs = () => (
        <>
            {queuing ? queue.confirm : null}
            <ConfirmDialog
                action={words.review.mark}
                body={`${actions.allMatches.value} · ${period.label}`}
                cancel={words.bulk.cancel}
                onAction={() => {
                    if (reviewBatch) {
                        writes.reviewed(reviewBatch);
                    }
                    setReviewBatch(null);
                }}
                onOpenChange={(isOpen) => {
                    if (!isOpen) {
                        setReviewBatch(null);
                    }
                }}
                open={reviewBatch !== null}
                title={`${words.review.markAll.value} (${count(reviewBatch?.length ?? 0)})`}
            />
            <ExportDialog
                onClose={() => setExporting(null)}
                onExport={(options) => exportCsv(exportRows, options)}
                open={exporting !== null}
                summary={{
                    entries: exportRows.length,
                    lines: exporting === null ? 0 : exportRows.reduce((n, row) => n + 1 + row.fees.length, 0),
                    filters: [
                        ...applied.map((chip) => chip.label),
                        ...(query.q.trim() === "" ? [] : [`"${query.q.trim()}"`]),
                    ],
                    net: cash(exportTotals.in - exportTotals.out, "always"),
                    view: [
                        exporting === "selected" ? actions.selectedOnly.value : actions.allMatches.value,
                        view?.name ?? tabNames[query.tab],
                        period.label,
                    ].join(" · "),
                }}
            />
        </>
    );

    const { inspector, sheetRow, split, listClass } = panelOf(byMerchant, docked, selected, drafting, setup);
    const queueSheet = queueSheetOf(queuing, docked, search.entry !== undefined, queue.active);
    const queueSheetOpen = queueSheet.open === true;
    const queueSheetRow = queueSheet.row;
    const detailStep = detailStepOf(queuing, queue, step);
    const queueDoneView = queueDoneOf(queuing, queue, queueLabel, exitReview);
    const author = authorOf(authors, selected);
    const closeEntry = () => {
        setSearch({ entry: null });
    };
    const batchHeader = (
        <BatchHeader
            accountName={list.names.account}
            batchId={query.batch}
            batchOf={list.batchOf}
            fallbackName={words.page.import.value}
            offsetAt={ledger.offsetAt}
            onClear={() => setSearch({ ...CLEARED, type: null })}
        />
    );

    const keys = () => {
        if (queuing && docked && !queue.done) {
            return <QueueKeys enabled queue={picked.length > 0 ? { ...queue, leave: clearPicked } : queue} />;
        }
        if (queuing || drafting) {
            return picked.length > 0 ? <ClearKey onClear={clearPicked} /> : null;
        }
        return (
            <Keys
                onClear={clearKeys}
                onOpen={openFocused}
                onPick={pickFocused}
                onStep={step}
                searchField={searchField}
                surface={surface}
            />
        );
    };

    return (
        <main
            className="@container flex min-h-dvh min-w-0 flex-col px-4 pb-6 sm:px-6 xl:h-full xl:min-h-0 xl:overflow-clip xl:pb-0"
            ref={surface}
        >
            {keys()}
            <TransactionsHeader
                counts={counts}
                onAdd={openAdd}
                onAddView={saveView}
                onExport={() => setExporting("all")}
                onMarkAll={!reviewDirty && reviewIds.length > 0 ? () => setReviewBatch(reviewIds) : null}
                onTab={onTab}
                onView={onView}
                onViewAction={(each, action) => {
                    if (action === "duplicate") {
                        void saved.duplicate(each, words.views.copyName({ name: each.name }).value);
                    } else if (action === "left") {
                        void saved.move(each.id, -1);
                    } else {
                        setDialog({ kind: action, view: each });
                    }
                }}
                reviewing={reviewing}
                search={search}
                setSearch={filtering}
                setup={setup}
                toolbar={toolbar()}
                tab={query.tab}
                transfers={transfers}
                view={view}
                viewCounts={viewCounts}
                views={saved.views}
            />
            <StatusBars />
            {queueDoneView ?? (
                <>
                    {batchHeader}
                    <Desk docked={docked} split={split}>
                        <section className={listClass}>
                            {kpis()}
                            <div className="flex min-w-0 shrink-0 flex-col gap-2 py-2 empty:hidden">{notices()}</div>
                            <RowsSurface className="@container relative flex min-h-0 min-w-0 flex-1 [scrollbar-width:none] flex-col xl:-mx-[9px] xl:overflow-y-auto xl:overscroll-contain xl:px-[9px] [&::-webkit-scrollbar]:hidden">
                                <div
                                    className={cn(
                                        "@container shrink-0 xl:group-data-split/desk:hidden",
                                        !showsWeek(query, byMerchant) && "hidden"
                                    )}
                                    data-parts
                                    data-week
                                >
                                    <ExpenseWeek
                                        fresh={setup}
                                        weekRows={(custom) => {
                                            const week = list.rows({ ...params, custom, span: undefined });
                                            return byAuthor(week, query, authors).filter((row) =>
                                                inTab(query.tab, row, list.review)
                                            );
                                        }}
                                        range={period.range}
                                        onAdd={openAdd}
                                        onWeek={(range) => filtering({ ...range, period: null, span: null })}
                                    />
                                </div>
                                <div
                                    className="flex min-w-0 flex-1 flex-col"
                                    key={contentKeyOf(byMerchant, view?.id ?? null, query.tab)}
                                    ref={viewMotion}
                                >
                                    {results()}
                                </div>
                            </RowsSurface>
                        </section>
                        {inspector ? (
                            <DeskDock
                                author={author}
                                categoryRequest={categoryRequest}
                                draftIncome={draftIncome}
                                drafting={drafting}
                                editAllRequest={editAllRequest}
                                onActions={() => setPaletteOpen(true)}
                                onClose={closeEntry}
                                onCloseDraft={closeDraft}
                                onCreatedDraft={createdDraft}
                                onDelete={deleteSelected}
                                onEditMerchant={setMerchantFor}
                                onStep={detailStep}
                                position={position}
                                queue={queueChrome}
                                revision={merchantSaves}
                                row={selected}
                            />
                        ) : null}
                    </Desk>
                    <div className="shrink-0" ref={flowMotion}>
                        {footer()}
                    </div>
                </>
            )}
            <ViewDialogs
                dialog={dialog}
                entries={(each) => viewCounts.get(each.id) ?? 0}
                onClose={() => setDialog(null)}
                onDelete={(each) => {
                    setDialog(null);
                    void saved.remove(each.id);
                    if (view?.id === each.id) {
                        setSearch({ view: null });
                    }
                }}
                onRename={(each, name) => {
                    setDialog(null);
                    void saved.rename(each.id, name);
                }}
                onSave={(name, keepSort) => {
                    setDialog(null);
                    void saved
                        .save({
                            ...(keepSort && { layout: layout.layout }),
                            name,
                            params: viewParams({
                                ...search,
                                accounts: filters.accounts.join(",") || undefined,
                                category: filters.categories.join(",") || undefined,
                            }),
                            sort: keepSort ? (search.sort ?? null) : null,
                        })
                        .then((id) => setSearch({ view: id }));
                }}
                views={saved.views}
            />
            {actionDialogs()}
            <SelectionBar
                count={picked.length}
                action={selectionAction}
                more={actionsAnchor}
                net={selectionNet}
                onAction={setAction}
                onClear={clearPicked}
                shortNet={
                    selectionNet.length > PHONE_NET_LIMIT
                        ? compactMoney(selectionTotals.in - selectionTotals.out, ledger.currency, numberLocale)
                        : null
                }
                widest={{
                    count: rows.length,
                    net: amountsHidden
                        ? selectionNet
                        : widestMoney((amount) => cash(amount, "always"), Math.max(totals.in, totals.out)),
                }}
            />
            {picked.length > 0 ? (
                <BulkActions
                    action={selectionAction}
                    list={list}
                    onClear={clearPicked}
                    onExport={() => setExporting("selected")}
                    onClose={() => setAction(null)}
                    onDelete={() => {
                        if (selectionAction) {
                            setAction({ ...selectionAction, step: "delete" });
                        }
                    }}
                    scope={
                        <SelectionScope
                            count={picked.length}
                            matchCount={filed.length}
                            net={selectionNet}
                            onSelectAll={() => {
                                setPickedIds(new Set(filed.map((row) => row.id)));
                                setAction(null);
                            }}
                            onSelectPage={() => {
                                setPickedIds((current) => new Set([...current, ...shown.map((row) => row.id)]));
                                setAction(null);
                            }}
                            hasUnselectedOnPage={!queuing && shown.some((row) => !pickedIds.has(row.id))}
                        />
                    }
                    picked={picked}
                />
            ) : null}
            {entryRule ? (
                <RuleDialog
                    onCreated={() => setEntryRule(null)}
                    onOpenChange={(isOpen) => {
                        if (!isOpen) {
                            setEntryRule(null);
                        }
                    }}
                    open
                    picked={[entryRule]}
                />
            ) : null}
            <MerchantDialog
                entryId={merchantFor}
                onClose={() => setMerchantFor(null)}
                onSaved={() => setMerchantSaves((saves) => saves + 1)}
            />
            <DeskSheet
                author={author}
                body="desk"
                docked={docked}
                draftIncome={draftIncome}
                drafting={drafting}
                onClose={closeEntry}
                onCloseDraft={closeDraft}
                onCreatedDraft={createdDraft}
                onDelete={deleteSelected}
                onEditMerchant={setMerchantFor}
                onStep={detailStep}
                open={queuing ? queueSheetOpen : undefined}
                position={position}
                queue={queueChrome}
                revision={merchantSaves}
                row={queuing ? queueSheetRow : sheetRow}
            />
        </main>
    );
}
