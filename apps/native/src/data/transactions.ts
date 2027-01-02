import { useState } from "react";

import type { Database } from "@/db/client";
import { transactions, transfers } from "@/db/schema";
import { firstWeekEnd, firstWeekOf, SHOWN_THROUGH_DAY } from "@/domain/first-week";
import type { FirstWeek } from "@/domain/first-week";
import { growing } from "@/domain/growing";
import { addLocalDays } from "@/domain/local-day";
import { ownEntriesSince, REGULAR_ENTRIES } from "@/domain/regulars-offer";

import { useCategoryMeta } from "./categories";
import type { CategoryMetaRow } from "./categories";
import { useLastImport } from "./last-import";
import { useLedgerZone } from "./ledger-zone";
import { NO_READ, NO_ROWS, useLiveQuery, useLiveRead, useLiveValue } from "./live-query";
import { sameRows } from "./same-rows";
import {
    arrivedSinceQuery,
    entryDatesQuery,
    firstEntryQuery,
    initialExpensesQuery,
    ledgerSizeQuery,
    logSplitMs,
    logTailRowsQuery,
    logWindowDaysQuery,
    logWindowRowsQuery,
    ownEntriesUpToQuery,
} from "./transactions-core";
import type { LOG_COLUMNS, Transaction } from "./transactions-core";

export function useTransactionCount(db: Database): number {
    // Aggregation without a group-by always reports one row, even over an empty ledger.
    return useLiveValue(
        transactions,
        () => ledgerSizeQuery(db),
        (rows) => rows[0]?.live ?? 0
    );
}

export interface CategoryDisplay {
    categoryName: string | null;
    categoryColor: string | null;
    categoryIcon: string | null;
    categoryEmoji: string | null;
}

interface LogComputed {
    lent: number;
    unsent: boolean;
}

type LogRow = {
    [K in keyof typeof LOG_COLUMNS]: K extends keyof Transaction
        ? Transaction[K]
        : K extends keyof LogComputed
          ? LogComputed[K]
          : never;
};

export type TransactionWithCategory = LogRow & CategoryDisplay;

function decorator<Row extends { categoryId: string | null }>(meta: Map<string, CategoryMetaRow>) {
    return growing(
        (page: readonly Row[]) =>
            page.map((row) => {
                const found = row.categoryId ? meta.get(row.categoryId) : undefined;
                return {
                    ...row,
                    categoryColor: found?.color ?? null,
                    categoryEmoji: found?.emoji ?? null,
                    categoryIcon: found?.icon ?? null,
                    categoryName: found?.name ?? null,
                };
            }),
        (held, added) => [...held, ...added]
    );
}

// `growing` keeps state between calls, so it lives in state until `meta` changes: decorated rows keep their identity
// through a page grow. Built in render, the compiler would count each call as a mutation and rebuild it with `rows`.
function useDecorator<Row extends { categoryId: string | null }>(meta: Map<string, CategoryMetaRow>) {
    const [held, setHeld] = useState(() => ({ decorate: decorator<Row>(meta), meta }));
    if (held.meta === meta) {
        return held.decorate;
    }
    const next = { decorate: decorator<Row>(meta), meta };
    setHeld(next);
    return next.decorate;
}

export function useDecoratedRows<Row extends { categoryId: string | null }>(
    db: Database,
    rows: readonly Row[]
): (Row & CategoryDisplay)[] {
    const meta = useCategoryMeta(db);
    const decorate = useDecorator<Row>(meta);
    return decorate(rows);
}

export function useArrivedSince(db: Database, sinceMs: number | null, limit: number): TransactionWithCategory[] {
    const rows = useLiveQuery(
        [transactions, transfers],
        () => (sinceMs === null ? NO_READ : arrivedSinceQuery(db, sinceMs, limit)),
        [sinceMs, limit]
    );
    return useDecoratedRows(db, rows);
}

export interface LoggedTransactions {
    head: TransactionWithCategory[];
    reachedEnd: boolean;
    splitMs: number;
    /** Keeps the same array, row objects included, through any write that leaves these rows alone. */
    tail: TransactionWithCategory[];
}

interface LogTail {
    floorMs: number;
    rows: LogRow[];
    splitMs: number;
}

/**
 * Category fields come from {@link useCategoryMeta}, not a join, so a rename repaints without a transaction write.
 * The window grows by days rather than paging: `useLiveQuery` re-runs on every write, and a cursor would shift.
 * Only `head` follows the clock; `tail` appends the new days on paging and keeps its row objects.
 */
export function useLoggedTransactions(db: Database, nowMs: number, days: number, enabled = true): LoggedTransactions {
    const dayRows = useLiveQuery(
        transactions,
        () => (enabled ? logWindowDaysQuery(db, nowMs, days) : NO_READ),
        [enabled, nowMs, days],
        nowMs
    );

    const floorMs = dayRows.at(-1)?.day?.getTime() ?? null;
    const reachedEnd = dayRows.length < days;
    const splitMs = logSplitMs(nowMs, useLedgerZone(db));
    const headFloorMs = floorMs === null ? null : Math.max(floorMs, splitMs);

    const headData = useLiveQuery(
        [transactions, transfers],
        () => (enabled ? logWindowRowsQuery(db, nowMs, headFloorMs) : NO_READ),
        [enabled, nowMs, headFloorMs],
        nowMs
    );
    const tailFloorMs = Math.min(floorMs ?? splitMs, splitMs);
    const tailRead = useLiveRead(
        [transactions, transfers],
        (previous: LogTail | null): LogTail => {
            if (!enabled) {
                return { floorMs: tailFloorMs, rows: NO_ROWS, splitMs };
            }
            const grown = previous !== null && previous.splitMs === splitMs && tailFloorMs < previous.floorMs;
            const rows = grown
                ? [...previous.rows, ...logTailRowsQuery(db, tailFloorMs, previous.floorMs).all()]
                : logTailRowsQuery(db, tailFloorMs, splitMs).all();
            return { floorMs: tailFloorMs, rows, splitMs };
        },
        [enabled, tailFloorMs, splitMs],
        (cached, next) => sameRows(cached.rows, next.rows)
    );
    const head = useDecoratedRows(db, headData);
    const tail = useDecoratedRows(db, tailRead.rows);

    return { head, reachedEnd, splitMs, tail };
}

export function useInitialExpenseCount(db: Database, nowMs: number) {
    return useLiveValue(
        transactions,
        () => initialExpensesQuery(db, nowMs),
        (rows) => rows.length,
        [nowMs]
    );
}

/** Epoch ms of the owner's earliest entry; reads nothing while `enabled` is off. */
export function useFirstEntryAt(db: Database, me: string | null, enabled: boolean): number | null {
    return useLiveValue(
        transactions,
        () => (enabled ? firstEntryQuery(db, me) : NO_READ),
        (rows) => rows[0]?.first?.getTime() ?? null,
        [enabled, me]
    );
}

/** Reads nothing while `enabled` is off, or once the first entry is too old for the card. */
export function useFirstWeek(db: Database, me: string | null, nowMs: number, enabled: boolean): FirstWeek | null {
    const firstMs = useFirstEntryAt(db, me, enabled);
    const zone = useLedgerZone(db);
    const since = firstMs !== null && firstMs >= addLocalDays(nowMs, -SHOWN_THROUGH_DAY, zone) ? firstMs : null;
    const rows = useLiveQuery(
        transactions,
        () => (since === null ? NO_READ : entryDatesQuery(db, me, since, firstWeekEnd(since, zone))),
        [since, me, zone.timeZone]
    );
    if (since === null) {
        return null;
    }
    const entries = rows.map((row) => ({ categoryId: row.categoryId, date: row.date.getTime() }));
    return firstWeekOf(since, entries, nowMs, zone);
}

/** How many entries the owner logged themselves, up to `REGULAR_ENTRIES`; reads nothing while `enabled` is off. */
export function useRegularEntries(db: Database, me: string | null, nowMs: number, enabled: boolean): number {
    const since = ownEntriesSince(useLastImport(db)?.importedAt ?? null, useLedgerZone(db));
    return useLiveValue(
        transactions,
        () => (enabled ? ownEntriesUpToQuery(db, me, since, nowMs, REGULAR_ENTRIES) : NO_READ),
        (rows) => rows.length,
        [enabled, me, since, nowMs]
    );
}
