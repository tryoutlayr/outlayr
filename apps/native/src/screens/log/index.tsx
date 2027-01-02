import { SectionList } from "@legendapp/list/section-list";
import type { SectionListRef } from "@legendapp/list/section-list";
import { countBucket } from "@outlayr/money/count-bucket";
import { isUsdValued } from "@outlayr/money/currency";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import type { RateTable } from "@outlayr/money/valuation";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useRef, useState } from "react";
import type { ReactElement, ReactNode } from "react";
import { Platform, useWindowDimensions, View } from "react-native";

import type { ActionMenuItem } from "@/components/action-menu";
import { useRecordAiConsent } from "@/components/ai-consent";
import { AmountsHiddenContext } from "@/components/amount-text";
import { DaySectionHeader } from "@/components/day-section-header";
import { FloatingAddButton } from "@/components/floating-add-button";
import type { RowTransaction } from "@/components/transaction-row";
import { useDisplaySettings, useSetting } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useBankAccounts } from "@/data/accounts";
import { useGlobalCurrency } from "@/data/app-meta";
import { useAutologUsage } from "@/data/autolog-cap";
import { useCurrentMainBudget } from "@/data/budgets";
import { goesWithPendingDelete } from "@/data/card-fees-core";
import type { PendingDeleteRow } from "@/data/card-fees-core";
import { useCategoryMeta } from "@/data/categories";
import { useLogOverviewIn } from "@/data/debts";
import { useFavouriteCurrencies } from "@/data/favourite-currencies";
import { usePendingPurchaseRows, usePendingRowDelete } from "@/data/installment-reads";
import { useLedgerZone } from "@/data/ledger-zone";
import { useFilteredTransactions, useUpcomingTransactions } from "@/data/log-filtered";
import {
    logPeriodFromStored,
    storedLogPeriod,
    useLogInsights,
    usePreviousLogInsights,
    useSparklineRows,
} from "@/data/log-totals";
import type { LogPeriod } from "@/data/log-totals";
import { useAiConsent } from "@/data/settings";
import type { AiConsent } from "@/data/settings-core";
import { useStreakDays } from "@/data/streak-days";
import type { StreakDays } from "@/data/streak-days";
import { useSubscriptionSuggestions } from "@/data/subscription-suggestions";
import { useInitialExpenseCount, useLoggedTransactions } from "@/data/transactions";
import type { LoggedTransactions, TransactionWithCategory } from "@/data/transactions";
import { LOG_PAGE_DAYS } from "@/data/transactions-core";
import { logTransferBounds, useLogTransfers } from "@/data/transfer-log";
import { useDeferredDelete } from "@/data/use-deferred-delete";
import { useNow } from "@/data/use-now";
import { useValuationIn } from "@/data/use-valuation";
import type { Valuation } from "@/data/valuation-source";
import { useValuedCurrencies } from "@/data/valued-currencies";
import type { Database } from "@/db/client";
import type { AuthGate } from "@/domain/auth-gate";
import { BALANCES_ACCOUNTS } from "@/domain/balances";
import { formatMonthTitle } from "@/domain/dates";
import { groupByDay, groupByDayAsItGrows, groupByMonth, joinDaySections } from "@/domain/day-sections";
import type { DayGroupable } from "@/domain/day-sections";
import { logCurrencyOptions } from "@/domain/log-currency-options";
import type { LogFilter, LogMenuFilter } from "@/domain/log-filter";
import { filterDetail, filterPeriodUnit } from "@/domain/log-filter";
import { logMeasureFromStored, storedLogMeasure } from "@/domain/log-measure";
import type { LogMeasure, NarrowedMeasure } from "@/domain/log-measure";
import { cursorStart } from "@/domain/log-period-cursor";
import type { CursorUnit } from "@/domain/log-period-cursor";
import { scopeHasFigures, scopeTotals } from "@/domain/log-scope-figures";
import { sparklineSeries } from "@/domain/log-sparkline";
import type { AutologAccess } from "@/domain/meta-values";
import { paywallHref } from "@/domain/paywall-trigger";
import { dayNumberStart, keyDayNumber } from "@/domain/streak";
import { mergeByRecency } from "@/domain/transfer-log-rows";
import type { TransferLogRow } from "@/domain/transfer-log-rows";
import { useAiGate } from "@/hooks/use-ai-gate";
import { useReviewAsk } from "@/hooks/use-review-ask";
import { useToReview } from "@/hooks/use-to-review";
import { useLanguage, useTranslation } from "@/i18n/context";
import { shareDayCard } from "@/lib/day-card-share";
import { isPad } from "@/lib/is-pad";
import { posthog } from "@/lib/posthog";
import { useTransactionRowActions } from "@/lib/use-transaction-row-actions";
import { useScreenSize, useTablet, useWideScreen } from "@/navigation/screen-frame";
import { useTabScroll } from "@/navigation/tab-bar";
import { selectedOrFirst } from "@/navigation/wide-split";
import { NothingSpentButton } from "@/screens/streak/components/nothing-spent-button";
import { markReviewedCommand } from "@/state/review-commands";
import { setNumberSettingCommand } from "@/state/settings-commands";
import { useAtomCommand } from "@/state/use-atom-command";
import { useColors } from "@/theme/use-colors";
import { useTourAutoStart } from "@/tour/use-tour-auto-start";

import { EntryDetail } from "./components/entry-detail";
import { LogAutologBacklog } from "./components/log-autolog-backlog";
import { LogAutologNudge } from "./components/log-autolog-nudge";
import { LogAutologPaused } from "./components/log-autolog-paused";
import { LogBankRelink } from "./components/log-bank-relink";
import { LogEntryActions } from "./components/log-entry-actions";
import { LogFilterChip } from "./components/log-filter-chip";
import { LogFirstWeek } from "./components/log-first-week";
import type { SparklineData } from "./components/log-insights";
import { LogInsights } from "./components/log-insights";
import { LogNoResults } from "./components/log-no-results";
import { FAB_CLEARANCE, LogPanes } from "./components/log-panes";
import { LogPaymentFailed } from "./components/log-payment-failed";
import { LogRegularsOffer } from "./components/log-regulars-offer";
import { LogShortcut, LogSurvey } from "./components/log-research";
import { LogReview } from "./components/log-review";
import { LogListRow, LogSelectedIdContext } from "./components/log-selection";
import { LogShelf } from "./components/log-shelf";
import { LogStreakLink, useCountLift } from "./components/log-streak-link";
import { LogSuggestPrompt } from "./components/log-suggest-prompt";
import { LogSyncOff } from "./components/log-sync-off";
import { LogTip } from "./components/log-tip";
import { LogToolbar } from "./components/log-toolbar";
import { LogTravelZone } from "./components/log-travel-zone";
import { UpcomingList, valueUpcoming } from "./components/log-upcoming";
import { ProfileChip } from "./components/profile-chip";
import { ProfileTitle } from "./components/profile-title";
import { logEntriesEqual } from "./entries-equal";
import { filterScopeLabel } from "./labels";
import { LOG_SCROLL_PROPS } from "./log-scroll";
import { useEntryAuthors } from "./use-entry-authors";
import { useRegularsOffer } from "./use-regulars-offer";

/** An iPad with room for the read-only detail beside the list. */
const THREE_COLUMN_MIN_WIDTH = 1100;
const LIST_BOTTOM_PADDING = 24;

function useSparkline(
    db: Database,
    nowMs: number,
    enabled: boolean,
    measure: LogMeasure,
    period: LogPeriod,
    displayCurrency: string,
    rates: RateTable,
    zone: LedgerZone
): SparklineData | null {
    const { startOfDay, addDays, addMonths } = zonedCalendar(zone);
    const today = startOfDay(new Date(nowMs));
    const floor = period === "month" ? addMonths(today, -1) : addDays(today, -7);
    const rows = useSparklineRows(
        db,
        nowMs,
        enabled && period !== "all",
        measure === "net",
        // A year samples twelve months, which the daily floor would cut short.
        period === "year" ? null : floor,
        displayCurrency,
        rates
    );

    if (!enabled || period === "all") {
        return null;
    }
    return { byMonth: period === "year", points: sparklineSeries(rows, measure, period, new Date(nowMs), zone) };
}

/** Starts under the name: the 32 tile plus the 12 gap. */
function RowHairline() {
    return <View className="bg-border ml-11 h-px" />;
}

/** What sits over the entries, one at a time. The offer for regulars sits among them, and the survey and tip wait. */
function LogMessage({ db, offerDue }: { db: Database; offerDue: boolean }) {
    return (
        <>
            <LogAutologNudge db={db} />
            <LogFirstWeek db={db} fallback={offerDue ? null : <LogSurvey db={db} />} />
            {offerDue ? null : <LogTip db={db} />}
        </>
    );
}

/** Pro keeps the held captures out of the ledger until the person picks them; Free still offers the upgrade. */
function AutologBanner({ access, waiting }: { access: AutologAccess; waiting: number }) {
    const router = useRouter();
    if (access !== "open") {
        return (
            <LogAutologPaused
                onPress={() => {
                    posthog?.capture("autolog_held_tapped", { waiting: countBucket(waiting) });
                    router.push(paywallHref("autolog"));
                }}
                waiting={waiting}
            />
        );
    }
    return <LogAutologBacklog onPress={() => router.push("/autolog-backlog")} waiting={waiting} />;
}

function headListRows(
    filter: LogFilter,
    head: readonly TransactionWithCategory[],
    filteredRows: readonly TransactionWithCategory[],
    transferRows: readonly TransferLogRow[],
    splitMs: number
) {
    if (filter === "transfers") {
        return transferRows;
    }
    if (filter === "all") {
        return mergeByRecency(
            head,
            transferRows.filter((transfer) => transfer.day.getTime() >= splitMs)
        );
    }
    return mergeByRecency(filteredRows, transferRows);
}

function useTailGrouping<T extends DayGroupable>(currency: string, rates: RateTable, zone: LedgerZone) {
    const [grouping, setGrouping] = useState(() => ({
        currency,
        zone,
        group: groupByDayAsItGrows<T>(currency, rates, zone),
        rates,
    }));
    if (grouping.currency === currency && grouping.rates === rates && grouping.zone.timeZone === zone.timeZone) {
        return grouping.group;
    }
    const next = { currency, zone, group: groupByDayAsItGrows<T>(currency, rates, zone), rates };
    setGrouping(next);
    return next.group;
}

// Keep merging and grouping in one hook so the compiler can cache both across tour and author updates.
function useLogSections(
    { head, splitMs, tail }: LoggedTransactions,
    filteredRows: readonly TransactionWithCategory[],
    transferRows: readonly TransferLogRow[],
    listFilter: LogFilter,
    monthly: boolean,
    isPending: (row: PendingDeleteRow) => boolean,
    { displayCurrency: currency, rates }: Valuation,
    zone: LedgerZone
) {
    const groupTail = useTailGrouping<LogRow>(currency, rates, zone);
    const tailTransfers = transferRows.filter((transfer) => transfer.day.getTime() < splitMs);
    const listRows = headListRows(listFilter, head, filteredRows, transferRows, splitMs);
    const tailRows = listFilter === "all" ? mergeByRecency(tail, tailTransfers) : [];
    const visibleRows = listRows.filter((row) => !isPending(row));
    const keptTail = tailRows.filter((row) => !isPending(row));
    const visibleTail = keptTail.length === tailRows.length ? tailRows : keptTail;
    const headSections = groupByDay(visibleRows, currency, rates, zone);
    const tailSections = groupTail(visibleTail);
    const sections = monthly
        ? groupByMonth(visibleRows, currency, rates, zone)
        : joinDaySections(headSections, tailSections, () =>
              groupByDay([...visibleRows, ...visibleTail], currency, rates, zone)
          );
    return { hasRows: listRows.length + tailRows.length > 0, sections, visibleRows, visibleTail };
}

type LogDaySection = ReturnType<typeof useLogSections>["sections"][number];

/** Puts the streak on today's section, and adds an empty one for it while today has no entries. */
function withToday(sections: readonly LogDaySection[], streakDays: StreakDays | null, today: number) {
    const key = String(today);
    const missing =
        streakDays !== null &&
        streakDays.streak.today !== "entries" &&
        !sections.some((section) => section.key === key);
    const empty: LogDaySection[] = missing ? [{ data: [], day: new Date(today), key, total: 0, totals: [] }] : [];
    return [...empty, ...sections].map((section) => ({
        ...section,
        streakDays: section.key === key ? streakDays : null,
    }));
}

/** A day picked on the streak screen. `opened` tells a second pick of the same day from the first. */
function usePickedDay(onPick: (day: number) => void) {
    const { day, opened } = useLocalSearchParams<{ day?: string; opened?: string }>();
    const [shown, setShown] = useState<string | undefined>();
    if (opened === shown) {
        return;
    }
    setShown(opened);
    const picked = keyDayNumber(day ?? "");
    if (picked !== null) {
        onPick(picked);
    }
}

function nothingToList(sectionCount: number, filter: LogMenuFilter, upcomingCount: number) {
    return sectionCount === 0 && (filter !== "upcoming" || upcomingCount === 0);
}

function listScope(filter: LogMenuFilter, narrowed: NarrowedMeasure | null) {
    const listFilter: LogFilter = narrowed ? "type" : filter;
    const headMeasure: LogMeasure = narrowed ?? "net";
    return { headMeasure, income: narrowed === "in", listFilter, monthly: narrowed !== null };
}

function useLogButtonClearance(early: boolean) {
    const { height } = useWindowDimensions();
    // The tabs already consume the system inset. Clear the button on arrival as well as at the end of a scroll.
    return early && Platform.OS === "android" && height < 700
        ? { marginBottom: 80, paddingBottom: 8 }
        : { marginBottom: 0, paddingBottom: FAB_CLEARANCE };
}

// A hook result lets the compiler cache the list sections even though the detail pane also reads threeColumn.
function useLogLayout() {
    const wide = useWideScreen();
    const { width: screenWidth } = useScreenSize();
    const tablet = useTablet();
    const padWide = tablet && wide;
    // Android's app bar sits over the summary pane and keeps the chip; iPad's bar spans every pane, so it moves down.
    const paneChip = isPad && wide;
    return { padWide, paneChip, threeColumn: padWide && screenWidth >= THREE_COLUMN_MIN_WIDTH, wide };
}

type LogRow = TransactionWithCategory | TransferLogRow;

/** The newest row the AI could suggest a category for: an expense, not a transfer leg, still uncategorized. */
function suggestTargetId(rows: readonly LogRow[], consent: AiConsent, gate: AuthGate): string | null {
    if (consent !== "unanswered" || gate !== "signed-in") {
        return null;
    }
    for (const row of rows) {
        if ("transferId" in row && row.transferId === null && row.categoryId === null && !row.income) {
            return row.id;
        }
    }
    return null;
}

interface DetailPickInput {
    sections: readonly { data: readonly LogRow[] }[];
    selectedId: string | null;
    threeColumn: boolean;
    /** Called under the upcoming filter, where these rows are the list. */
    upcoming: () => readonly TransactionWithCategory[];
    upcomingOnly: boolean;
}

/** What the three-column detail shows, out of the rows the list draws. */
function detailPick({ sections, selectedId, threeColumn, upcoming, upcomingOnly }: DetailPickInput) {
    const byId = new Map<string, LogRow>();
    if (!threeColumn) {
        return { byId, future: false, id: null, row: null };
    }
    const rows = upcomingOnly ? upcoming() : sections.flatMap((section) => section.data);
    for (const row of rows) {
        byId.set(row.id, row);
    }
    const id = selectedOrFirst(selectedId, [...byId.keys()]);
    return {
        byId,
        future: upcomingOnly,
        id,
        row: id === null ? null : (byId.get(id) ?? null),
    };
}

function PadProfileChip({ show }: { show: boolean }) {
    return show ? <ProfileChip /> : null;
}

interface LogDetailPaneProps {
    currency: string;
    future: boolean;
    isPending: (row: PendingDeleteRow) => boolean;
    nowMs: number;
    onDelete: (id: string) => void;
    onEdit: (id: string) => void;
    onPressRow: (id: string) => void;
    rates: RateTable;
    row: RowTransaction | null;
    rowMenu: (transaction: TransactionWithCategory, scheduled: boolean) => readonly ActionMenuItem[];
    showCents: boolean;
}

function LogDetailPane({
    currency,
    future,
    isPending,
    nowMs,
    onDelete,
    onEdit,
    onPressRow,
    rates,
    row,
    rowMenu,
    showCents,
}: LogDetailPaneProps) {
    if (row === null) {
        return null;
    }
    return (
        <EntryDetail
            actions={rowMenu(row, future)}
            currency={currency}
            future={future}
            isPending={isPending}
            key={row.id}
            nowMs={nowMs}
            onDelete={onDelete}
            onEdit={onEdit}
            onPressRow={onPressRow}
            rates={rates}
            row={row}
            showCents={showCents}
        />
    );
}

export function Log() {
    const db = useDatabase();
    const zone = useLedgerZone(db);
    useReviewAsk(db);
    const aiConsent = useAiConsent(db);
    const aiGate = useAiGate();
    const recordAiConsent = useRecordAiConsent();
    const setNumberSetting = useAtomCommand(setNumberSettingCommand);
    const markReviewed = useAtomCommand(markReviewedCommand);
    const { access, waiting } = useAutologUsage(db);
    const offerDue = useRegularsOffer(db, waiting);
    const router = useRouter();
    const listRef = useRef<SectionListRef>(null);
    const tabScroll = useTabScroll("(transactions)", (y) =>
        listRef.current?.getNativeScrollRef()?.scrollTo({ animated: true, y })
    );
    const { padWide, paneChip, threeColumn, wide } = useLogLayout();
    const { separator } = useColors();
    const t = useTranslation();
    const { language } = useLanguage();
    // Screen state: an `appMeta` setting would change the currency new transactions record in.
    const [displayOverride, setDisplayOverride] = useState<string | null>(null);
    const globalCurrency = useGlobalCurrency(db);
    const favouriteCurrencies = useFavouriteCurrencies(db);
    const valuation = useValuationIn(db, displayOverride ?? globalCurrency);
    const { displayCurrency: currency, rates } = valuation;
    // An account in its undo window must not linger here.
    const { pendingId: pendingAccountId } = useDeferredDelete("account");
    const nowMs = useNow();
    const {
        banks: accountsOverview,
        debts: debtsOverview,
        dues,
    } = useLogOverviewIn(db, valuation, nowMs, pendingAccountId);
    const accountRows = useBankAccounts(db);
    const debts =
        debtsOverview.youOwe.length + debtsOverview.owedToYou.length + debtsOverview.settled.length > 0
            ? {
                  currency,
                  due: debtsOverview.due,
                  owedToYou: debtsOverview.owedToYouTotal,
                  youOwe: debtsOverview.youOweTotal,
              }
            : null;
    const valued = useValuedCurrencies(db);
    const { showCents, swapTimeLabel, use24Hour } = useDisplaySettings().state;
    const showUpcoming = useSetting("showUpcoming");
    const showUpcomingSoon = useSetting("showUpcomingSoon");
    const logViewLineGraph = useSetting("logViewLineGraph");
    const amountsHidden = useSetting("hideAmounts");
    const firstWeekday = useSetting("firstWeekday");
    const period = logPeriodFromStored(useSetting("logInsightsTimeFrame"));
    const measure = logMeasureFromStored(useSetting("logInsightsType"));

    const [filter, setFilter] = useState<LogMenuFilter>("all");
    const [categoryId, setCategoryId] = useState<string | null>(null);
    // Only the three-column layout reads it; the other layouts keep pushing the editor.
    const [selectedId, setSelectedId] = useState<string | null>(null);
    // Screen state, not a setting: a Log that reopens narrowed looks like it lost the other half of the money.
    const [narrowed, setNarrowed] = useState<NarrowedMeasure | null>(null);
    const { headMeasure, income, listFilter, monthly } = listScope(filter, narrowed);
    // Seeded once: re-seeding as the clock ticks would step the calendar filters out from under the user.
    const [cursors, setCursors] = useState<Record<CursorUnit, Date>>(() => ({
        day: new Date(nowMs),
        month: new Date(nowMs),
        week: new Date(nowMs),
    }));

    usePickedDay((day) => {
        setNarrowed(null);
        setFilter("day");
        setCursors((current) => ({ ...current, day: dayNumberStart(day, zone) }));
    });

    const [days, setDays] = useState(LOG_PAGE_DAYS);
    // One flag behind every `not all` branch: the head/tail reads are Log's money, and filters read none of them.
    const readingHead = listFilter === "all";

    const categoryMeta = useCategoryMeta(db);
    const filterableCategories = [...categoryMeta]
        .filter(([, meta]) => meta.parentId == null)
        .map(([id, meta]) => ({ id, meta }));
    const activeCategoryId = categoryId ?? filterableCategories[0]?.id ?? null;

    const cursorUnit: CursorUnit = filter === "week" || filter === "month" ? filter : "day";
    const cursor = cursors[cursorUnit];
    const detail = filterPeriodUnit(filter)
        ? filterDetail(filter, { cursor, firstWeekday, zone })
        : filterScopeLabel(t, filter, activeCategoryId ? categoryMeta.get(activeCategoryId)?.name : null);

    const logged = useLoggedTransactions(db, nowMs, days, readingHead);
    const { head, reachedEnd, tail } = logged;
    const transferBounds = logTransferBounds({
        cursor,
        filter: listFilter,
        firstWeekday,
        zone,
        page: { floor: (tail.at(-1) ?? head.at(-1))?.day ?? null, reachedEnd },
    });
    const transferRows = useLogTransfers(db, nowMs, transferBounds);
    const filteredRows = useFilteredTransactions(db, nowMs, {
        categoryId: activeCategoryId,
        cursor,
        filter: listFilter,
        firstWeekday,
        zone,
        income,
    });
    // The section renders only under its own filter or the all view's setting, so the scan waits for either.
    const showUpcomingSection = filter === "upcoming" || (listFilter === "all" && showUpcoming);
    const upcoming = useUpcomingTransactions(db, nowMs, showUpcomingSoon, showUpcomingSection);
    const subscriptions = useSubscriptionSuggestions(db, nowMs);
    const insights = useLogInsights(db, nowMs, period, firstWeekday, currency, rates);
    const previousInsights = usePreviousLogInsights(db, nowMs, period, firstWeekday, currency, rates);
    const mainBudget = useCurrentMainBudget(db, nowMs, period === "month");
    const currencyOptions = logCurrencyOptions({
        // `rates` holds only the on-screen currency (#237); a USD value needs no table.
        convertible: (code) => isUsdValued(code) || valued.has(code),
        favourites: favouriteCurrencies,
        global: globalCurrency,
        produced: insights.perCurrency.map((figures) => figures.currencyCode),
    });
    const pendingPurchase = usePendingPurchaseRows(db);
    const transferIds = new Set(transferRows.map((transfer) => transfer.id));
    const { pendingCuotas, pendingId, requestDelete } = usePendingRowDelete(db);
    const openRowActions = useTransactionRowActions(nowMs, requestDelete);
    const cardOptions = { currency, showCents, swapTimeLabel, use24Hour, zone };
    const isPending = (row: PendingDeleteRow) =>
        goesWithPendingDelete(row, pendingId, pendingCuotas) || pendingPurchase.has(row.id);
    // Filtered like the day sections, or a deleted future row lingers under the undo toast.
    const upcomingRows = showUpcomingSection ? upcoming.rows.filter((row) => !isPending(row)) : [];
    const { hasRows, sections, visibleRows, visibleTail } = useLogSections(
        logged,
        filteredRows,
        transferRows,
        listFilter,
        monthly,
        isPending,
        valuation,
        zone
    );
    const noRows = listFilter === "all" && !hasRows;
    const expenses = useInitialExpenseCount(db, nowMs);
    const clearance = useLogButtonClearance(readingHead && expenses <= 3);
    const sparkline = useSparkline(db, nowMs, logViewLineGraph && !noRows, headMeasure, period, currency, rates, zone);
    useTourAutoStart("log", hasRows);
    useTourAutoStart(
        "subscriptions",
        !noRows && listFilter === "all" && upcomingRows.some((row) => row.recurringType !== RECURRING_TYPE.none)
    );
    const toReview = useToReview(db);
    const reviewRows = toReview.rows.filter((row) => !goesWithPendingDelete(row, pendingId, pendingCuotas));
    const { authorKey, authorOf } = useEntryAuthors([
        ...reviewRows,
        ...head,
        ...tail,
        ...filteredRows,
        ...transferRows,
        ...upcomingRows,
    ]);

    // In the sections themselves, so a recycled cell re-renders when the target or the consent moves.
    const suggestId = suggestTargetId(
        sections.flatMap((section) => section.data),
        aiConsent,
        aiGate
    );
    // LegendList's SectionList keeps `extraData` to itself, so what rows read rides on each section.
    const view = { ...cardOptions, authorKey, language, monthly, suggestId, threeColumn };
    const today = zonedCalendar(zone).startOfLocalDay(nowMs);
    const streakDays = useStreakDays(db, nowMs, readingHead);
    const countLift = useCountLift(streakDays);
    const listSections = withToday(sections, streakDays, today).map((section, index) => ({
        ...section,
        first: index === 0,
        // Above the second day with entries, or null where the offer has no place.
        offerDue: readingHead && section.key === sections[1]?.key ? offerDue : null,
        today,
        view,
    }));
    const emptyResult = !noRows && nothingToList(sections.length, filter, upcomingRows.length);
    // Over the unwindowed filtered read and the sections' own rows, so the day subtotals agree to the cent.
    const scopeFigures =
        filter === "all" || !scopeHasFigures(visibleRows) ? null : scopeTotals(visibleRows, currency, rates);

    const {
        byId: rowById,
        future: detailFuture,
        id: detailId,
        row: detailRow,
    } = detailPick({
        sections,
        selectedId,
        threeColumn,
        upcoming: () => valueUpcoming(upcomingRows, currency, rates, nowMs, zone),
        upcomingOnly: filter === "upcoming",
    });

    // Transfer ids route to their own screen; `transactions/[id]` would open empty.
    const openEditor = (rowId: string) =>
        router.push(transferIds.has(rowId) ? `/transactions/transfers/${rowId}` : `/transactions/${rowId}`);
    // A tap picks the entry beside the list; an auto-logged one is reviewed by the tap, not by the automatic pick.
    const selectRow = (rowId: string) => {
        setSelectedId(rowId);
        if (rowById.get(rowId)?.unreviewed) {
            markReviewed({ db, ids: [rowId] });
        }
    };
    // A review or history row may sit outside the loaded list, where selecting it would show nothing.
    const openRow = (rowId: string) => {
        if (rowById.has(rowId)) {
            selectRow(rowId);
            return;
        }
        openEditor(rowId);
    };
    const rowMenu = (transaction: TransactionWithCategory, scheduled: boolean) =>
        transferIds.has(transaction.id) ? [] : openRowActions(transaction, scheduled);

    // The promoted figure under a filter chip; the Log's own head shows all three.
    const onMeasure = (next: LogMeasure) => {
        setNumberSetting({ db, key: "logInsightsType", value: storedLogMeasure(next) });
    };

    const toolbar = (
        <LogToolbar
            filter={filter}
            onFilter={(next) => {
                setNarrowed(null);
                setFilter(next);
            }}
            onSearch={() => router.push("/search")}
        />
    );

    let autologBanner: ReactNode = null;
    if (listFilter === "all") {
        autologBanner =
            waiting > 0 ? (
                <AutologBanner access={access} waiting={waiting} />
            ) : (
                <LogMessage db={db} offerDue={offerDue} />
            );
    }

    const summaryHeader = (
        <>
            <PadProfileChip show={paneChip} />
            <LogPaymentFailed />
            <LogBankRelink />
            {filter === "all" ? (
                <LogInsights
                    insights={insights}
                    previous={previousInsights}
                    limit={{
                        budget: mainBudget,
                        currency: globalCurrency,
                        nowMs,
                        onPress: () => router.push("/balances/overall"),
                    }}
                    narrowed={narrowed}
                    onNarrow={setNarrowed}
                    period={period}
                    onPeriod={(next) => {
                        setNumberSetting({
                            db,
                            key: "logInsightsTimeFrame",
                            value: storedLogPeriod(next),
                        });
                    }}
                    displayCurrency={currency}
                    currencyOptions={currencyOptions}
                    onDisplayCurrency={setDisplayOverride}
                    onManageCurrencies={() => router.push("/settings/currency")}
                    sparkline={sparkline}
                />
            ) : (
                <LogFilterChip
                    filter={filter}
                    detail={detail}
                    categories={filterableCategories}
                    categoryId={activeCategoryId}
                    onCategory={setCategoryId}
                    cursor={cursor}
                    onCursor={(next) =>
                        setCursors((current) => ({
                            ...current,
                            // Period filters fetch on a unit's first instant; a raw cursor finds nothing.
                            [cursorUnit]: cursorStart(cursorUnit, next, firstWeekday, zone),
                        }))
                    }
                    firstWeekday={firstWeekday}
                    zone={zone}
                    nowMs={nowMs}
                    onClear={() => setFilter("all")}
                    totals={scopeFigures}
                    measure={measure}
                    onMeasure={onMeasure}
                    displayCurrency={currency}
                />
            )}
            <LogSyncOff db={db} />
            <LogTravelZone db={db} />
            {listFilter === "all" ? (
                <LogReview
                    db={db}
                    questions={toReview.questions.filter(({ entryId }) => entryId === null || entryId !== pendingId)}
                    zone={zone}
                    authorOf={authorOf}
                    currency={currency}
                    menuItems={(transaction) => rowMenu(transaction, false)}
                    nowMs={nowMs}
                    onConfirm={(ids) => markReviewed({ db, ids })}
                    onDelete={requestDelete}
                    onOpenAll={() => router.push("/review")}
                    onPress={openRow}
                    rates={rates}
                    rows={reviewRows}
                />
            ) : null}
            {listFilter === "all" ? (
                <LogShelf
                    hideEmpty={expenses <= 3}
                    zone={zone}
                    upcoming={upcomingRows}
                    accounts={accountRows}
                    overview={accountsOverview}
                    debts={debts}
                    dues={dues}
                    showUpcoming={showUpcomingSection}
                    currency={currency}
                    rates={rates}
                    showCents={showCents}
                    nowMs={nowMs}
                    stacked={padWide}
                    subscriptions={subscriptions}
                    onOpenUpcoming={() => router.push("/settings/upcoming")}
                    onOpenSubscriptions={() => router.push("/subscriptions/suggested")}
                    onOpenAccounts={() => router.navigate(BALANCES_ACCOUNTS)}
                    onOpenDebts={() => router.navigate(BALANCES_ACCOUNTS)}
                />
            ) : null}
            {autologBanner}
        </>
    );

    const listHeaderTail = (
        <>
            {filter === "upcoming" ? (
                <UpcomingList
                    zone={zone}
                    authorOf={authorOf}
                    transactions={upcomingRows}
                    currency={currency}
                    rates={rates}
                    onPress={openRow}
                    menuItems={(transaction) => rowMenu(transaction, true)}
                    nowMs={nowMs}
                />
            ) : null}
            {emptyResult ? <LogNoResults /> : null}
            {readingHead && expenses === 0 ? <LogEntryActions first /> : null}
        </>
    );

    function listFooter() {
        if (listFilter !== "all") {
            return null;
        }
        const offer = sections.length === 1 ? <LogRegularsOffer db={db} due={offerDue} /> : null;
        if (waiting > 0) {
            return offer;
        }
        return (
            <>
                {offer}
                {expenses > 0 && expenses < 3 ? <LogEntryActions first={false} /> : null}
                {visibleRows.length === 1 && visibleTail.length === 0 && !suggestId ? <LogShortcut db={db} /> : null}
            </>
        );
    }

    const list = (listHeader: ReactElement, bottomPadding: number) => (
        <SectionList
            {...tabScroll}
            {...LOG_SCROLL_PROPS}
            ref={listRef}
            className="bg-background"
            style={{ marginBottom: clearance.marginBottom }}
            contentInsetAdjustmentBehavior="automatic"
            sections={filter === "upcoming" ? [] : listSections}
            keyExtractor={(item) => item.id}
            itemsAreEqual={logEntriesEqual}
            stickySectionHeadersEnabled={false}
            ItemSeparatorComponent={RowHairline}
            recycleItems
            onEndReachedThreshold={0.5}
            onEndReached={() => {
                if (listFilter === "all" && !reachedEnd) {
                    setDays((current) => current + LOG_PAGE_DAYS);
                }
            }}
            contentContainerStyle={{ flexGrow: 1, paddingBottom: bottomPadding, paddingHorizontal: 20 }}
            ListHeaderComponent={listHeader}
            ListFooterComponent={listFooter()}
            renderSectionHeader={({ section }) => (
                <>
                    {section.offerDue === null ? null : <LogRegularsOffer db={db} due={section.offerDue} />}
                    <DaySectionHeader
                        zone={zone}
                        section={section}
                        first={section.first}
                        plain
                        beside={
                            section.streakDays ? (
                                <LogStreakLink lift={countLift} streak={section.streakDays.streak} />
                            ) : undefined
                        }
                        label={monthly ? formatMonthTitle(section.day, language, zone) : undefined}
                        onShare={
                            monthly || section.data.length === 0 ? undefined : () => shareDayCard(section, cardOptions)
                        }
                        trailing={
                            section.streakDays && section.data.length === 0 ? (
                                <NothingSpentButton
                                    confirmed={section.streakDays.streak.today === "nothing"}
                                    day={section.streakDays.today}
                                    surface="log"
                                    today
                                />
                            ) : undefined
                        }
                    />
                </>
            )}
            renderItem={({ item }) => (
                <>
                    <LogListRow
                        zone={zone}
                        author={authorOf(item.createdBy, item.unsent)}
                        transaction={item}
                        currency={currency}
                        dated={monthly}
                        rates={rates}
                        onPress={openRow}
                        menuItems={rowMenu(item, false)}
                        onDelete={requestDelete}
                    />
                    {item.id === suggestId ? (
                        <LogSuggestPrompt onAnswer={(allowed) => recordAiConsent(db, allowed)} />
                    ) : null}
                </>
            )}
        />
    );

    const detailPane = (
        <LogDetailPane
            currency={currency}
            future={detailFuture}
            isPending={isPending}
            nowMs={nowMs}
            onDelete={requestDelete}
            onEdit={openEditor}
            onPressRow={openRow}
            rates={rates}
            row={detailRow}
            rowMenu={rowMenu}
            showCents={showCents}
        />
    );

    return (
        <AmountsHiddenContext value={amountsHidden}>
            <LogSelectedIdContext value={detailId}>
                {toolbar}
                {wide ? (
                    <LogPanes detail={detailPane} hasDetail={threeColumn} separator={separator} summary={summaryHeader}>
                        {list(listHeaderTail, LIST_BOTTOM_PADDING)}
                    </LogPanes>
                ) : (
                    <>
                        {list(
                            <>
                                {summaryHeader}
                                {listHeaderTail}
                            </>,
                            clearance.paddingBottom
                        )}
                        <FloatingAddButton />
                    </>
                )}
                <ProfileTitle inPane={paneChip} />
            </LogSelectedIdContext>
        </AmountsHiddenContext>
    );
}
