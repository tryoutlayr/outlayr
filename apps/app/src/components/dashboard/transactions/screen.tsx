import ArrowDataTransferHorizontalIcon from "@hugeicons/core-free-icons/ArrowDataTransferHorizontalIcon";
import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import CoinsDollarIcon from "@hugeicons/core-free-icons/CoinsDollarIcon";
import Invoice01Icon from "@hugeicons/core-free-icons/Invoice01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { placed } from "@outlayr/money/ledger-log";
import { useEventListener, useOnChange } from "@outlayr/shared/lifecycle";
import { useMatch } from "@tanstack/react-router";
import { Button } from "panelui-web/button";
import { Chip } from "panelui-web/chip";
import { useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { useAccountFlows } from "@/components/dashboard/accounts/flows";
import { download } from "@/components/dashboard/download";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useRowsEnter } from "@/components/dashboard/use-rows-enter";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { IconButton } from "@/components/ui/icon-button";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { photoSrc } from "@/lib/photo-src";
import { authorBucket, FORMER_AUTHORS } from "@/lib/profile-authors";
import { useProfileMembers } from "@/lib/profile-sharing";

import type { EmptyContent } from "../home/empty";
import { figureOf } from "../home/rows";
import type { FoldedRow } from "../home/rows";
import { BulkBar } from "./bulk-bar";
import { useLayout } from "./columns";
import { EntrySheet } from "./entry-sheet";
import { ExportDialog } from "./export-dialog";
import type { ExportOptions } from "./export-dialog";
import { FilterRow, useAmountLabel } from "./filter-row";
import type { PickOption } from "./filter-row";
import { useInlineWrites } from "./inline-edit";
import type { Editing, InlineField } from "./inline-edit";
import { LedgerTable } from "./ledger-table";
import { MerchantDialog } from "./merchant-dialog";
import { MerchantGroups, useMerchantView } from "./merchant-groups";
import type { MerchantView } from "./merchant-groups";
import { csvOf, exportLines, inTab, pageOf, queryRows, rowOf, tabCounts, tally } from "./model";
import { NO_TAG } from "./options";
import type { Sort, Tab } from "./options";
import { TransactionsBar } from "./page-bar";
import { usePeriodChoice } from "./period-chip";
import { ReviewDesk } from "./review-desk";
import { RollingMoney } from "./rolling-money";
import { useRowWrites } from "./row-actions";
import { appliedPatch, useSavedViews, viewParams } from "./saved-views";
import type { SavedView } from "./saved-views";
import { merchantParam, pageQueryOf, patched } from "./search";
import type { PageQuery, PageSearch, SearchPatch } from "./search";
import { deleteToasts, useDeleteEntries } from "./use-delete";
import { useEntryAuthors } from "./use-entry-authors";
import type { EntryAuthors } from "./use-entry-authors";
import { useHandler } from "./use-handler";
import { useLedgerList } from "./use-ledger-list";
import type { LedgerList, ListParams } from "./use-ledger-list";
import { ViewDialogs } from "./view-dialogs";
import type { ViewDialog } from "./view-dialogs";
import { ViewTabs, useTabNames } from "./view-tabs";

const PAGE_SIZE = 15;
const TYPING =
    "input, textarea, select, [contenteditable=true], [role=listbox], [role=menu], [role=dialog], [role=alertdialog]";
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

const groupsByDay = (sort: Sort, transfers: boolean) => !transfers && (sort === "newest" || sort === "oldest");

const contentKeyOf = (byMerchant: boolean, viewId: string | null, tab: Tab) =>
    byMerchant ? "merchant" : (viewId ?? tab);

const isFresh = (ledger: Ledger) =>
    ledger.rows.length === 0 && ledger.transfers.length === 0 && ledger.upcoming.length === 0;

const narrowedBy = (appliedCount: number, q: string) => appliedCount > 0 || q.trim() !== "";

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

const pinnedRows = (pinned: { ids: readonly string[] } | null, rows: readonly FoldedRow[]) => {
    if (pinned === null) {
        return null;
    }
    const byId = new Map(rows.map((row) => [row.id, row]));
    return pinned.ids.flatMap((id) => byId.get(id) ?? []);
};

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

const upcomingRowsOf = (query: PageQuery, params: ListParams, list: LedgerList, authors: EntryAuthors) => {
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

const tagOptionsOf = (rows: readonly FoldedRow[], list: LedgerList, noTag: string): PickOption[] => {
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
    list: LedgerList,
    authors: EntryAuthors,
    byMerchant: boolean
) {
    const scope = { ...params, merchants: [] };
    const rows = byAuthor(list.rows(scope), query, authors).filter((row) => inTab(query.tab, row, list.review));
    return byMerchant ? rows : [...rows, ...upcomingRowsOf(query, scope, list, authors)];
}

const merchantOptionsOf = (rows: readonly FoldedRow[], list: LedgerList): PickOption[] => {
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

const viewCountsOf = (views: readonly SavedView[], list: LedgerList, authors: EntryAuthors) =>
    new Map(
        views.map((each) => {
            const scoped = pageQueryOf(patched({}, appliedPatch(each)));
            const accounts = each.params.accounts?.split(",") ?? [];
            const categories = each.params.category?.split(",") ?? [];
            const rows = list.rows(listParamsOf(scoped, accounts, categories));
            const matched = byAuthor(rows, scoped, authors).filter((row) => inTab(scoped.tab, row, list.review));
            return [each.id, matched.length];
        })
    );

interface AppliedInput {
    amountLabel: (query: PageQuery) => string;
    authors: EntryAuthors;
    filters: { accounts: readonly string[]; categories: readonly string[] };
    list: LedgerList;
    query: PageQuery;
    sharing: ReturnType<typeof useIntlayer<"profile-sharing">>;
    words: ReturnType<typeof useIntlayer<"dashboard-ledger">>;
}

const appliedOf = ({ amountLabel, authors, filters, list, query, sharing, words }: AppliedInput) => {
    const chips: { key: string; label: string; patch: SearchPatch }[] = [];
    if (query.batch !== undefined) {
        chips.push({
            key: "batch",
            label: list.batchOf(query.batch)?.name || words.page.import.value,
            patch: { batch: null },
        });
    }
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

interface EmptyInput {
    actions: ReturnType<typeof useIntlayer<"dashboard-transaction-actions">>;
    add: ReturnType<typeof useIntlayer<"dashboard">>["add"];
    allReview: () => void;
    fresh: boolean;
    legacy: ReturnType<typeof useIntlayer<"dashboard-transactions">>;
    list: LedgerList;
    narrowedByFilter: boolean;
    onAdd: () => void;
    onAll: () => void;
    onAllDates: () => void;
    query: PageQuery;
    reviewing: boolean;
    setSearch: (patch: SearchPatch) => void;
    transfers: boolean;
    words: ReturnType<typeof useIntlayer<"dashboard-ledger">>;
}

/** What the table shows when it has no row for this tab, its filters, or an import that no longer exists. */
function emptyOf({
    actions,
    add,
    allReview,
    fresh,
    legacy,
    list,
    narrowedByFilter,
    onAdd,
    onAll,
    onAllDates,
    query,
    reviewing,
    setSearch,
    transfers,
    words,
}: EmptyInput): EmptyContent {
    if (query.batch !== undefined && !list.batchOf(query.batch)) {
        return {
            action: (
                <Button onClick={() => setSearch({ ...CLEARED, type: null })} size="sm">
                    {words.tabs.all}
                </Button>
            ),
            body: actions.batchMissing,
            title: words.empty.noResults,
        };
    }
    if (fresh && !narrowedByFilter) {
        return {
            action: <Button onClick={onAdd}>{transfers ? words.page.newTransfer : add.entry}</Button>,
            body: legacy.empty.line,
            title: legacy.empty.title,
        };
    }
    if (reviewing) {
        const scoped = narrowedByFilter || query.span !== "all";
        return {
            action: (
                <div className="flex flex-wrap justify-center gap-2">
                    <Button onClick={onAll} size="sm" variant="outline">
                        {words.tabs.all}
                    </Button>
                    {scoped ? (
                        <Button onClick={allReview} size="sm">
                            {actions.allReview}
                        </Button>
                    ) : null}
                </div>
            ),
            body: scoped ? words.empty.noResultsLine : words.empty.reviewLine,
            title: scoped ? words.empty.noResults : words.empty.reviewTitle,
        };
    }
    const recover = () => {
        if (narrowedByFilter) {
            setSearch({ ...CLEARED, type: null });
        } else if (query.span === "all") {
            onAll();
        } else {
            onAllDates();
        }
    };
    const action = () => {
        if (narrowedByFilter) {
            return words.empty.clearAll;
        }
        return query.span === "all" ? words.tabs.all : words.filters.allTime;
    };
    return {
        action: (
            <Button onClick={recover} size="sm" variant="outline">
                {action()}
            </Button>
        ),
        body: words.empty.noResultsLine,
        title: words.empty.noResults,
    };
}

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

function Figure({ children, label, tone = "" }: { children: ReactNode; label: ReactNode; tone?: string }) {
    return (
        <span className="inline-flex max-w-full flex-wrap items-baseline gap-x-2 wrap-anywhere">
            <span className="text-muted-foreground text-app-label">{label}</span>
            <span
                className={`text-app-title max-w-full overflow-x-auto font-mono font-medium whitespace-nowrap tabular-nums ${tone}`}
            >
                {children}
            </span>
        </span>
    );
}

interface TransactionsScreenProps {
    search: PageSearch;
    setSearch: (patch: SearchPatch, options?: { replace?: boolean }) => void;
}

/** The page's keys live here so the screen itself holds no hook after its rows. */
function Keys({
    onClear,
    onStep,
    open,
    searchField,
}: {
    onClear: () => void;
    onStep: (by: 1 | -1) => void;
    open: boolean;
    searchField: RefObject<HTMLInputElement | null>;
}) {
    useEventListener(
        (listener) => {
            document.addEventListener("keydown", listener);
            return () => document.removeEventListener("keydown", listener);
        },
        (event: KeyboardEvent) => {
            if (
                event.metaKey ||
                event.ctrlKey ||
                event.altKey ||
                (event.target instanceof Element && event.target.closest(TYPING))
            ) {
                return;
            }
            if (event.key === "/" && !open) {
                event.preventDefault();
                searchField.current?.focus();
            } else if ((event.key === "j" || event.key === "k") && !open) {
                onStep(event.key === "j" ? 1 : -1);
            } else if (event.key === "Escape" && !open) {
                onClear();
            }
        }
    );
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
    const sharing = useIntlayer("profile-sharing");
    const { add } = useIntlayer("dashboard");
    const { open } = useAccountFlows();
    const { locale } = useLocale();
    const { money } = useDisplayFormat();
    const amountLabel = useAmountLabel();
    const searchField = useRef<HTMLInputElement>(null);
    const loaded = useMatch({ from: "/_account/_app", select: (match) => match.loaderData, shouldThrow: false });
    const saved = useSavedViews();
    const list = useLedgerList(loaded?.userId, search.batch, saved.views);
    const members = useProfileMembers(loaded?.profileId ?? null);
    const authors = useEntryAuthors(list, members, loaded?.userId ?? null);
    const layout = useLayout();
    const writes = useRowWrites();
    const inline = useInlineWrites();
    const tabNames = useTabNames();
    const deleteEntries = useDeleteEntries();
    const period = usePeriodChoice(search);
    const rowsEnter = useRowsEnter();
    const [merchantFor, setMerchantFor] = useState<string | null>(null);
    const [merchantSaves, setMerchantSaves] = useState(0);
    // Nothing is paged or pinned until the reader asks; a mismatch with the current filters is page one.
    const [paging, setPaging] = useState<{ key: string | null; page: number }>({ key: null, page: 0 });
    const [pinned, setPinned] = useState<{ ids: readonly string[]; key: string } | null>(null);
    const [editingAt, setEditing] = useState<(Editing & { pin?: true }) | null>(null);
    const [stepDir, setStepDir] = useState<"next" | "prev" | undefined>(undefined);
    const [tagFocus, setTagFocus] = useState<string | null>(null);
    const [exporting, setExporting] = useState<"all" | "selected" | null>(null);
    const [upcomingExpanded, setUpcomingExpanded] = useState(false);
    const [reviewDirty, setReviewDirty] = useState(false);
    const [reviewBatch, setReviewBatch] = useState<readonly string[] | null>(null);
    const [pickedIds, setPickedIds] = useState<ReadonlySet<string>>(new Set());
    const [dialog, setDialog] = useState<ViewDialog | null>(null);

    const endEdit = useHandler(() => setEditing(null));
    const startEdit = useHandler((field: InlineField, id: string) => setEditing({ field, id, pin: true }));
    const tagEscape = useHandler((id: string) => {
        setTagFocus(id);
        setEditing(null);
    });
    const clearTagFocus = useHandler((id: string) => setTagFocus((current) => (current === id ? null : current)));
    const clearPicked = useHandler(() => setPickedIds(new Set()));
    const openRow = useHandler((row: FoldedRow) => {
        setStepDir(undefined);
        setSearch({ entry: row.id });
    });
    const pick = useHandler((id: string) =>
        setPickedIds((current) => {
            const next = new Set(current);
            if (!next.delete(id)) {
                next.add(id);
            }
            return next;
        })
    );
    const removeRow = useHandler((id: string) => deleteEntries([id]));
    const editMerchant = useHandler((id: string) => setMerchantFor(id));

    const { query } = period;
    const reviewing = query.tab === "review";
    const byMerchant = search.group === "merchant" && query.tab === "expenses";
    const filterKey = JSON.stringify([filters.period.key, query, filters.accounts, filters.categories, byMerchant]);
    const [scope, setScope] = useState(filterKey);
    if (scope !== filterKey) {
        setScope(filterKey);
        setEditing(null);
        setPinned(null);
        setTagFocus(null);
        setPickedIds(new Set());
        setUpcomingExpanded(false);
        setReviewDirty(false);
        setReviewBatch(null);
        setExporting(null);
    }
    const selectReview = (id: string) => setSearch({ entry: id }, { replace: true });
    const resumeReview = useHandler((id: string) => {
        if (reviewing) {
            selectReview(id);
        }
    });

    useOnChange([filterKey, pickedIds.size], ([key], [previous, count]) => {
        if (key !== previous && count > 0) {
            deleteToasts.add({ title: actions.selectChanged.value });
        }
    });

    // Keep large derivations below the last hook so the compiler can cache them.
    const params = listParamsOf(query, filters.accounts, filters.categories);
    const queried = list.rows(params);
    const all = byAuthor(queried, query, authors);
    const rows = all.filter((row) => inTab(query.tab, row, list.review));
    const merchants = useMerchantView(byMerchant, rows, list, filterKey, search.entry);
    const upcomingRows = byMerchant ? NO_ROWS : upcomingRowsOf(query, params, list, authors);
    const page = pageOf(rows.length, paging.key === filterKey ? paging.page : 0, PAGE_SIZE);
    // An edit can move a row out of this page under the active sort, so the page keeps its rows until it changes.
    const pinKey = `${filterKey}#${page.page}#${ledger.rows.length + ledger.transfers.length}`;
    const holding = pinned?.key === pinKey;
    const editing = holding ? editingAt : null;
    const shown = (holding ? pinnedRows(pinned, rows) : null) ?? rows.slice(page.first, page.last);
    // Pinned here, not in startEdit: a handler closing over `shown` changes on every keystroke,
    // and every row would re-render with it.
    if (editingAt?.pin) {
        setPinned({ ids: shown.map((row) => row.id), key: pinKey });
        setEditing({ field: editingAt.field, id: editingAt.id });
    }
    const pickAll = () => {
        const ids = shown.map((row) => row.id);
        const every = ids.every((id) => pickedIds.has(id));
        setPickedIds((current) => {
            const next = new Set(current);
            for (const id of ids) {
                if (every) {
                    next.delete(id);
                } else {
                    next.add(id);
                }
            }
            return next;
        });
    };
    const goTo = (next: number) => {
        // A pin is for the page being edited; coming back to it later should show the live order.
        setPinned(null);
        setPaging({ key: filterKey, page: next });
    };
    const visibleUpcoming = upcomingExpanded || upcomingRows.some((row) => row.id === search.entry);
    const browsed = browseOrder(merchants, rows, upcomingRows, visibleUpcoming);
    const selectedIndex = search.entry === undefined ? -1 : browsed.findIndex((row) => row.id === search.entry);
    const position = positionOf(selectedIndex, browsed.length, legacy.detail.position);
    const selected = reviewing ? null : selectedOf(search.entry, browsed, selectedIndex, ledger, list.text);
    const step = (by: 1 | -1) => {
        if (pickedIds.size > 0) {
            return;
        }
        // Nothing open: J starts at the first row the table shows, K at its first overall row.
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
        // Stepping onto an entry the table doesn't show moves to its page; a row already on screen stays put.
        const at = rows.findIndex((row) => row.id === next.id);
        // Upcoming entries only render on the first page.
        const onScreen = at === -1 ? page.page === 0 : shown.some((row) => row.id === next.id);
        if (!merchants && !onScreen) {
            const target = at === -1 ? 0 : Math.floor(at / PAGE_SIZE);
            if (target === page.page) {
                // A page held still after an inline edit hides the target; stepping releases it.
                setPinned(null);
            } else {
                goTo(target);
            }
        }
        setStepDir(by === 1 ? "next" : "prev");
        setSearch({ entry: next.id }, { replace: true });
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
    const transfers = query.tab === "transfers";
    const grouped = groupsByDay(query.sort, transfers);
    const counts = tabCounts(all, list.review);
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
    const narrowedByFilter = narrowedBy(applied.length, query.q);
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
        <RollingMoney currency={ledger.currency} sign={sign} value={value} />
    );
    const moves = rows.flatMap((row) => ("fromId" in row ? [row] : []));
    const moved = moves.reduce((sum, move) => sum + move.amount, 0);
    const fees = moves.reduce((sum, move) => sum + move.fees.reduce((each, fee) => each + fee.amount, 0), 0);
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
            return (
                <>
                    {top ? (
                        <span className="flex flex-wrap gap-2">
                            {words.kpi.route}
                            <span className="text-foreground font-medium wrap-anywhere">
                                {words.transferName({
                                    from: list.names.account(top.from),
                                    to: list.names.account(top.to),
                                })}
                            </span>
                        </span>
                    ) : null}
                    {into ? (
                        <Figure
                            label={words.kpi.netInto({ account: list.names.account(into[0]) })}
                            tone={into[1] < 0 ? "text-app-spend" : "text-app-income"}
                        >
                            {roll(into[1], "always")}
                        </Figure>
                    ) : null}
                </>
            );
        }
        if (query.tab === "expenses") {
            return <Figure label={words.footer.spent}>{roll(totals.out)}</Figure>;
        }
        if (query.tab === "income") {
            return (
                <Figure label={words.footer.in} tone="text-app-income">
                    {roll(totals.in, "always")}
                </Figure>
            );
        }
        const net = (
            <Figure label={words.footer.net} tone={totals.in < totals.out ? "text-app-spend" : "text-app-income"}>
                {roll(totals.in - totals.out, "always")}
            </Figure>
        );
        const breakdown = (
            <>
                <Figure label={words.footer.in} tone="text-app-income">
                    {roll(totals.in, "always")}
                </Figure>
                <Figure label={words.footer.out} tone="text-app-spend">
                    {roll(-totals.out, "always")}
                </Figure>
            </>
        );
        return (
            <>
                <details className="@xl:hidden">
                    <summary className="cursor-pointer py-1">{net}</summary>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 py-1">{breakdown}</div>
                </details>
                <div className="hidden flex-wrap gap-x-4 gap-y-1 @xl:flex">
                    {breakdown}
                    {net}
                </div>
            </>
        );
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
            <div className="grid min-w-0 grid-cols-2 gap-2 @sm:gap-3.5 @[36rem]:grid-cols-3">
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

    const empty = () =>
        emptyOf({
            actions,
            add,
            allReview,
            fresh,
            legacy,
            list,
            narrowedByFilter,
            onAdd: () => open({ kind: transfers ? "transfer" : "entry" }),
            onAll: exitReview,
            onAllDates: () => filtering({ from: null, period: null, span: "all", to: null }),
            query,
            reviewing,
            setSearch,
            transfers,
            words,
        });

    const picked = rows.filter((row) => pickedIds.has(row.id));
    const exportRows = exporting === "selected" ? picked : rows;
    const exportTotals = exporting === "selected" ? tally(ledger, picked) : totals;
    const pageAll = shown.length > 0 && shown.every((row) => pickedIds.has(row.id));
    const picking = {
        all: pageAll,
        onPick: pick,
        onPickAll: pickAll,
        some: shown.some((row) => pickedIds.has(row.id)),
    };
    const reviewIds = reviewing ? rows.map((row) => row.id) : [];
    const count = (value: number) => value.toLocaleString(locale);

    const results = () => {
        if (reviewing && (rows.length > 0 || (!narrowedByFilter && !fresh))) {
            return (
                <ReviewDesk
                    activeId={search.entry}
                    key={filterKey}
                    list={list}
                    onExit={exitReview}
                    dirty={reviewDirty}
                    onDirtyChange={setReviewDirty}
                    onReview={(id, draft) => writes.reviewed([id], () => resumeReview(id), draft)}
                    onSelect={selectReview}
                    rows={rows}
                />
            );
        }
        if (merchants && rows.length > 0) {
            return (
                <MerchantGroups
                    data={merchants}
                    onDismiss={() => setSearch({ entry: null }, { replace: true })}
                    key={filterKey}
                    list={list}
                    onOpen={openRow}
                    onShowEntries={(name) => filtering({ group: null, merchant: merchantParam([name]) })}
                    selected={selected?.id ?? null}
                />
            );
        }
        return (
            <LedgerTable
                authors={authors}
                editing={editing}
                empty={empty()}
                grouped={grouped}
                inline={inline}
                label={words.page.title.value}
                layout={layout}
                list={list}
                listed={rows}
                onDelete={removeRow}
                onEditMerchant={editMerchant}
                onEndEdit={endEdit}
                onOpen={openRow}
                onStartEdit={startEdit}
                onTagEscape={tagEscape}
                onTagFocus={clearTagFocus}
                picked={pickedIds}
                picking={picking}
                pagination={pagination()}
                rows={shown}
                selected={selected?.id ?? null}
                tagFocus={tagFocus}
                transfers={transfers}
                upcoming={page.page === 0 ? upcomingRows : NO_ROWS}
                upcomingExpanded={visibleUpcoming}
                onUpcomingChange={setUpcomingExpanded}
                writes={writes}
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
    const tabs = () => (
        <ViewTabs
            counts={counts}
            onAddView={saveView}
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
            tab={query.tab}
            view={view}
            viewCounts={viewCounts}
            views={saved.views}
        />
    );
    const filterRow = () => (
        <FilterRow
            by={query.loggedBy}
            byMerchant={merchants}
            layout={layout}
            matches={rows.length}
            merchants={merchantOptions}
            onByMerchantChange={(enabled) =>
                filtering(enabled ? { group: "merchant", type: "expenses" } : { group: null })
            }
            onSaveView={saveView}
            people={personOptions}
            query={query}
            searchField={searchField}
            setSearch={filtering}
            tags={tagOptions}
            transfers={transfers}
        />
    );
    const notices = () => (
        <>
            {reviewing && ledger.opening === null && list.review.size > rows.length ? (
                <div className="px-0.5">
                    <Button onClick={allReview} size="sm" variant="link">
                        {actions.allReview} <span className="font-mono tabular-nums">{count(list.review.size)}</span>
                    </Button>
                </div>
            ) : null}
            {applied.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                    {applied.map((chip) => (
                        <Chip
                            className="h-auto min-h-8 max-w-full py-1 whitespace-normal [&>button]:shrink-0"
                            key={chip.key}
                            onRemove={() => filtering(chip.patch)}
                            removeLabel={chip.label}
                            size="lg"
                        >
                            <span className="min-w-0 wrap-anywhere">{chip.label}</span>
                        </Chip>
                    ))}
                    <Button
                        onClick={() =>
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
                        size="sm"
                        variant="ghost"
                    >
                        <HugeiconsIcon icon={Cancel01Icon} strokeWidth={2} />
                        {words.filters.clearAll}
                    </Button>
                </div>
            ) : null}
            {selected && selectedIndex < 0 ? (
                <div className="text-app-label flex items-center justify-between gap-2 border-t py-1">
                    {actions.outside}
                    <Button
                        onClick={() =>
                            setSearch({
                                ...CLEARED,
                                entry: selected.id,
                                from: selected.day,
                                to: selected.day,
                                type: null,
                            })
                        }
                        size="sm"
                        variant="ghost"
                    >
                        {actions.showDay}
                    </Button>
                </div>
            ) : null}
            {picked.length > 0 ? (
                <BulkBar
                    list={list}
                    onClear={clearPicked}
                    onDelete={() => {
                        deleteEntries(picked.map((row) => row.id));
                        clearPicked();
                    }}
                    picked={picked}
                >
                    {pageAll ? actions.onPage({ count: count(shown.length) }) : null}
                    {pageAll && picked.length < rows.length ? (
                        <Button
                            onClick={() => setPickedIds(new Set(rows.map((row) => row.id)))}
                            size="sm"
                            variant="ghost"
                        >
                            {actions.selectMatches({ count: count(rows.length) })}
                        </Button>
                    ) : null}
                    <Button className="ms-auto" onClick={() => setExporting("selected")} size="sm" variant="outline">
                        {words.page.export}
                    </Button>
                </BulkBar>
            ) : null}
        </>
    );
    const pagination = () => {
        if (rows.length === 0 || reviewing || byMerchant) {
            return null;
        }
        return (
            <div className="text-app-label flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 border-t px-4 py-1.5">
                <span className="text-muted-foreground text-app-caption font-mono tabular-nums">
                    {words.footer.range({
                        first: count(page.first + 1),
                        last: count(page.last),
                        total: count(rows.length),
                    })}
                </span>
                <span className="flex-1" />
                {page.pages > 1 ? (
                    <span className="flex items-center gap-2">
                        <IconButton
                            disabled={page.page === 0}
                            icon={ArrowLeft01Icon}
                            label={words.footer.previous.value}
                            onClick={() => goTo(page.page - 1)}
                            size="sm"
                            variant="ghost"
                        />
                        <span className="text-app-label font-mono tabular-nums">
                            {count(page.page + 1)} / {count(page.pages)}
                        </span>
                        <IconButton
                            disabled={page.page === page.pages - 1}
                            icon={ArrowRight01Icon}
                            label={words.footer.next.value}
                            onClick={() => goTo(page.page + 1)}
                            size="sm"
                            variant="ghost"
                        />
                    </span>
                ) : null}
            </div>
        );
    };
    const totalsRow = () => {
        if (rows.length === 0 || reviewing || byMerchant) {
            return null;
        }
        return (
            <div className="text-app-label text-muted-foreground flex flex-wrap items-center gap-x-3.5 gap-y-2 px-3 sm:px-1">
                <span className="text-app-label">{period.label}</span>
                <span className="flex-1" />
                <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">
                    {footerFigures()}
                    {perPerson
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
            </div>
        );
    };
    const actionDialogs = () => (
        <>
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

    return (
        <main className="flex min-h-dvh min-w-0 flex-col px-4 pb-6 sm:px-6">
            <Keys onClear={clearPicked} onStep={step} open={reviewing || selected !== null} searchField={searchField} />
            <div className="@container flex min-h-dvh min-w-0 flex-1 flex-col gap-2">
                <div className="flex min-w-0 flex-1 flex-col gap-3 @xl:gap-[18px]">
                    <TransactionsBar
                        search={search}
                        setSearch={filtering}
                        reviewing={reviewing}
                        onExport={() => setExporting("all")}
                        onMarkAll={!reviewDirty && reviewIds.length > 0 ? () => setReviewBatch(reviewIds) : null}
                        setup={fresh}
                        transfers={transfers}
                    />
                    {tabs()}
                    {kpis()}
                    {filterRow()}
                    {notices()}
                    <div
                        className="@container flex min-w-0 flex-1 flex-col"
                        {...rowsEnter}
                        data-motion="dissolve"
                        key={contentKeyOf(byMerchant, view?.id ?? null, query.tab)}
                    >
                        {results()}
                    </div>
                    {totalsRow()}
                </div>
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
                <MerchantDialog
                    entryId={merchantFor}
                    onClose={() => setMerchantFor(null)}
                    onSaved={() => setMerchantSaves((saves) => saves + 1)}
                />
            </div>
            <EntrySheet
                author={selected && authors.shared ? authors.labelOf(authors.authorOf(selected)) : null}
                onClose={() => {
                    setStepDir(undefined);
                    setSearch({ entry: null });
                }}
                onDelete={(row) => {
                    setStepDir(undefined);
                    setSearch({ entry: null });
                    deleteEntries([row.id]);
                }}
                onEditMerchant={setMerchantFor}
                onStep={step}
                position={position}
                revision={merchantSaves}
                row={selected}
                step={stepDir}
            />
        </main>
    );
}
