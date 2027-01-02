import { offsetTransitions } from "@outlayr/money/ledger-zone";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { and, asc, isNull, lte, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { Database } from "@/db/client";
import { transactions, transfers } from "@/db/schema";
import { dayNumber, keyDayNumber, streakOf } from "@/domain/streak";
import type { Streak } from "@/domain/streak";

import { useMeta } from "./app-meta";
import type { SpendDb } from "./budget-spent";
import { kept, NO_PENDING_DELETES } from "./deletion-plan";
import type { PendingDeletes } from "./deletion-plan";
import { useLedgerZone } from "./ledger-zone";
import { useLiveRead } from "./live-query";
import { usePendingDeletes } from "./use-deferred-delete";

const DAY_MS = 86_400_000;

interface Scope {
    nowMs: number;
    pending: PendingDeletes;
    zone: LedgerZone;
}

/**
 * One instant per day with a live entry, newest first, and now and then a second one from the same day. It steps down
 * the date index a day at a time, so its cost follows the days and not the entries: 10 years of 16 entries a day took
 * 7 ms, where a DISTINCT over the same rows took 82.
 */
function entryInstants(db: SpendDb, { nowMs, pending, zone }: Scope): number[] {
    const live = and(isNull(transactions.deletedAt), kept("transactions", pending));
    const upToNow = lte(transactions.date, new Date(nowMs));
    const first = db
        .select({ date: transactions.date })
        .from(transactions)
        .where(and(live, upToNow))
        .orderBy(asc(transactions.date))
        .limit(1)
        .get();
    if (first === undefined) {
        return [];
    }
    const at = sql.raw("hop.at");
    // The day's start, or the clock change inside it: the hours before one are counted with the old offset.
    const dayStart = (offset: number, from: number) =>
        sql`MAX(${at} - ((${at} + ${offset}) % ${DAY_MS} + ${DAY_MS}) % ${DAY_MS}, ${from})`;
    let from = first.date.getTime();
    const branches = offsetTransitions(zone.offsetAt, from, nowMs).map((change) => {
        const branch = sql`WHEN ${at} < ${change.at} THEN ${dayStart(change.before, from)}`;
        from = change.at;
        return branch;
    });
    const before = sql`CASE ${sql.join(branches, sql` `)} WHEN 1 THEN ${dayStart(zone.offsetAt(nowMs), from)} END`;
    // One upper bound at a time: SQLite seeks with the first and walks every row above the second, 18 s on 58,000 rows.
    const newest = (bound: SQL) =>
        sql`(SELECT ${transactions.date} FROM ${transactions} WHERE ${and(live, bound)} ORDER BY ${transactions.date} DESC LIMIT 1)`;
    const rows = db.all<{ at: number }>(
        sql`WITH RECURSIVE hop(at) AS (SELECT ${newest(upToNow)} UNION ALL SELECT ${newest(sql`${transactions.date} < ${before}`)} FROM hop WHERE ${at} IS NOT NULL) SELECT at FROM hop WHERE at IS NOT NULL`
    );
    return rows.map((row) => row.at);
}

/** Every row: with no index on a transfer's date, stepping through 3,000 of them took 7.7 s and reading them 3 ms. */
function transferInstants(db: SpendDb, { nowMs, pending }: Scope): number[] {
    const rows = db
        .select({ date: transfers.date })
        .from(transfers)
        .where(and(isNull(transfers.deletedAt), lte(transfers.date, new Date(nowMs)), kept("transfers", pending)))
        .all();
    return rows.map((row) => row.date.getTime());
}

/** Every day up to now with a live entry or transfer, oldest first, by the entry's own date in the ledger's zone. */
export function entryDays(
    db: SpendDb,
    nowMs: number,
    zone: LedgerZone,
    pending: PendingDeletes = NO_PENDING_DELETES
): number[] {
    const scope = { nowMs, pending, zone };
    const days = new Set<number>();
    for (const at of [...entryInstants(db, scope), ...transferInstants(db, scope)]) {
        days.add(dayNumber(at, zone));
    }
    return [...days].sort((a, b) => a - b);
}

function sameDays(a: readonly number[], b: readonly number[]): boolean {
    return a.length === b.length && a.every((day, index) => day === b[index]);
}

const NO_DAYS: number[] = [];

export interface StreakDays {
    entryDays: readonly number[];
    nothingDays: readonly number[];
    streak: Streak;
    today: number;
}

/** Null while the ledger has no entries up to now, which is also when nothing about a streak is shown. */
export function useStreakDays(db: Database, nowMs: number, enabled = true): StreakDays | null {
    const zone = useLedgerZone(db);
    const pending = usePendingDeletes();
    const { account, category, purchase, row } = pending;
    const days = useLiveRead(
        [transactions, transfers],
        () => (enabled ? entryDays(db, nowMs, zone, pending) : NO_DAYS),
        [db, enabled, nowMs, zone, account, category, purchase, row],
        sameDays,
        nowMs
    );
    const confirmed = useMeta(db, "nothingSpentDays");
    const nothingDays = confirmed.flatMap((key) => keyDayNumber(key) ?? []);
    const today = dayNumber(nowMs, zone);
    return days.length === 0
        ? null
        : { entryDays: days, nothingDays, streak: streakOf({ entryDays: days, nothingDays, today }), today };
}
