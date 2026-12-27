import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { getTableName } from "drizzle-orm";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";

import { installments, outsideMoves, outsidePayments, transactions, transfers } from "@/db/schema";
import { clockAdvances, nextClockWake } from "@/domain/clock";

import { subscribeToTableChanges } from "./database-changes";
import { useTabPaused } from "./tab-pause";

const BOUNDED_TABLES: string[] = [
    getTableName(installments),
    getTableName(transactions),
    getTableName(transfers),
    getTableName(outsidePayments),
    getTableName(outsideMoves),
];
const MOUNT_RESTATE_AFTER_MS = 60_000;

let readingMs = Date.now();
let clockTimer: ReturnType<typeof setTimeout> | null = null;
let readLedgerZone: (() => LedgerZone) | undefined;
let wakeDelay: ((nowMs: number) => number) | null = null;
let teardown: (() => void)[] = [];
const subscribers = new Set<() => void>();

function publish(candidateMs: number): void {
    if (!clockAdvances(readingMs, candidateMs)) {
        return;
    }
    readingMs = candidateMs;
    // oxlint-disable-next-line unicorn/no-useless-spread -- a notified screen can unmount and unsubscribe, which would skip the subscriber after it
    for (const notify of [...subscribers]) {
        notify();
    }
}

function nextRowAfter(read: (afterMs: number) => number | null, nowMs: number): number | null {
    try {
        return read(nowMs);
    } catch (error) {
        console.warn("[outlayr] reading the next dated row failed", error);
        return null;
    }
}

function armClock(): void {
    if (clockTimer != null) {
        clearTimeout(clockTimer);
    }
    const nowMs = Date.now();
    clockTimer = setTimeout(
        () => {
            clockTimer = null;
            publish(Date.now());
            armClock();
        },
        wakeDelay?.(nowMs) ?? nextClockWake(nowMs, null, readLedgerZone?.())
    );
}

// The database opens before deferred background work can bind the next dated row.
export function setClockZoneSource(read: () => LedgerZone): void {
    readLedgerZone = read;
    if (clockTimer !== null && wakeDelay === null) {
        armClock();
    }
}

export function bindNextRowSource(read: (afterMs: number) => number | null, zone: LedgerZone): () => void {
    const delay = (nowMs: number) => nextClockWake(nowMs, nextRowAfter(read, nowMs), zone);
    wakeDelay = delay;
    if (zone.timeZone !== null) {
        // The last tick in the previous zone can be on yesterday's side of the new midnight.
        publish(Date.now());
    }
    if (clockTimer != null) {
        armClock();
    }
    return () => {
        if (wakeDelay === delay) {
            wakeDelay = null;
            if (clockTimer !== null) {
                armClock();
            }
        }
    };
}

function start(): void {
    armClock();

    const phase = AppState.addEventListener("change", (state) => {
        if (state === "active") {
            publish(Date.now());
            // JS timers stall in the background, so the pending one may target a time that already went by.
            armClock();
        }
    });
    const changes = BOUNDED_TABLES.map((tableName) =>
        subscribeToTableChanges(tableName, () => {
            publish(Date.now());
            armClock();
        })
    );

    const zoneChanges = subscribeToTableChanges("appMeta", () => {
        if (wakeDelay === null) {
            armClock();
        }
    });
    teardown = [() => phase.remove(), zoneChanges, ...changes];
}

function stop(): void {
    if (clockTimer != null) {
        clearTimeout(clockTimer);
        clockTimer = null;
    }
    for (const off of teardown) {
        off();
    }
    teardown = [];
}

function subscribe(notify: () => void): () => void {
    // A mounting screen restates a stale reading, but not a fresher one: each restatement re-renders every
    // screen bounded by it.
    const nowMs = Date.now();
    if (nowMs - readingMs > MOUNT_RESTATE_AFTER_MS) {
        publish(nowMs);
    }
    subscribers.add(notify);
    if (subscribers.size === 1) {
        start();
    }

    return () => {
        subscribers.delete(notify);
        if (subscribers.size === 0) {
            stop();
        }
    };
}

export function readNow(): number {
    return readingMs;
}

/**
 * The one "now" every date-bounded read shares: a screen freezing its own `Date.now()` at mount hides rows saved
 * after it. Moves on a write to any `BOUNDED_TABLES` table, on returning to the foreground, at ledger midnight, and
 * when the time of a dated row passes.
 */
export function useNow(): number {
    return useSyncExternalStore(useTabPaused(subscribe), readNow);
}
