import type { OffsetAt } from "@outlayr/money/ledger-zone";
import { isoDay, utcOffsetOf, wallNoon } from "@outlayr/money/ledger-zone";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { entryInstant } from "../mcpEntries";

class InvalidTimestamp extends Schema.TaggedError<InvalidTimestamp>()("InvalidTimestamp", { message: Schema.String }) {}

export const isoTimestamp = (instant: number) => DateTime.formatIso(DateTime.makeUnsafe(instant));

const ISO_TIMESTAMP =
    /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/;

export function parseTimestamp(timestamp: string) {
    if (!ISO_TIMESTAMP.test(timestamp)) {
        return null;
    }
    const instant = Date.parse(timestamp);
    const day = timestamp.slice(0, 10);
    // Date.parse rolls impossible dates such as February 30 into the following month.
    return Number.isFinite(instant) && isoDay(wallNoon(day), 0) === day ? instant : null;
}

interface EntryTime {
    date?: string | undefined;
    timestamp?: string | undefined;
}

// Search and recent transactions retain the original filing day even if the ledger changes zones.
export const filedDay = (row: { day: number; month: number }, offsetAt: OffsetAt) =>
    isoDay(row.day, utcOffsetOf(row.day, offsetAt(row.day), row.month));

export const matchesFiledTime = (
    row: { date: number; day: number; month: number },
    { date, timestamp }: EntryTime,
    offsetAt: OffsetAt
) =>
    (date === undefined || date.trim() === filedDay(row, offsetAt)) &&
    (timestamp === undefined || parseTimestamp(timestamp) === row.date);

export const resolveEntryInstant = Effect.fn("McpTimestamp.resolveEntryInstant")(function* resolveEntryInstant(
    { date, timestamp }: EntryTime,
    now: number,
    offsetAt: OffsetAt,
    current?: number
) {
    if (timestamp === undefined) {
        if (date === undefined && current !== undefined) {
            return current;
        }
        const wanted = yield* entryInstant(date, now, offsetAt);
        // Repeating the ledger day on an edit must not reset a bank time to noon or now.
        return current !== undefined && isoDay(wanted, offsetAt(wanted)) === isoDay(current, offsetAt(current))
            ? current
            : wanted;
    }

    const instant = parseTimestamp(timestamp);
    if (instant === null) {
        return yield* new InvalidTimestamp({
            message: "Use an ISO 8601 timestamp with Z or an explicit offset, such as 2026-10-08T12:35:00-04:00.",
        });
    }
    const ledgerDay = isoDay(instant, offsetAt(instant));
    if (date !== undefined && date.trim() !== ledgerDay) {
        return yield* new InvalidTimestamp({ message: `date must match the timestamp's ledger day (${ledgerDay}).` });
    }
    return instant;
});
