import { DAY_MS, filedOn, firstOffsetChange } from "@outlayr/money/ledger-zone";
import type { OffsetAt } from "@outlayr/money/ledger-zone";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { sql } from "drizzle-orm";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import type { Database } from "@/db/client";
import { transaction } from "@/db/transaction";
import { signals } from "@/lib/app-events";
import type { Watch } from "@/lib/app-events";
import { warnAndContinue } from "@/lib/warn-and-continue";

import { Meta } from "./app-meta-core";
import { ledgerZoneOf } from "./ledger-zone";

const CHUNK = 2000;
// JS Date stops here; an offset probe one past it throws.
const LAST_INSTANT = 8.64e15;
const UI_YIELD = Duration.millis(1);

export class RefileDaysError extends Schema.TaggedError<RefileDaysError>()("RefileDaysError", {
    cause: Schema.Defect(),
}) {}

const failed = (cause: unknown) => new RefileDaysError({ cause });

type Piece = [start: number, end: number, day: number, month: number];

// Spans of instants that share a filing. Inside one, the offset holds and no local midnight passes,
// so the wall date and its filing do too; a few thousand spans replace a JS call per row.
export function filingPieces(utcDays: Iterable<number>, offsetAt: OffsetAt): Piece[] {
    const pieces: Piece[] = [];
    for (const from of utcDays) {
        const until = Math.min(from + DAY_MS, LAST_INSTANT + 1);
        let start = from;
        while (start < until) {
            const offset = offsetAt(start);
            let end = Math.min(until, (Math.floor((start + offset) / DAY_MS) + 1) * DAY_MS - offset);
            if (offsetAt(end - 1) !== offset) {
                end = firstOffsetChange(start, end - 1, offset, offsetAt);
            }
            const { day, month } = filedOn(start, offsetAt);
            pieces.push([start, end, day, month]);
            start = end;
        }
    }
    return pieces;
}

const utcDayOf = sql`date - ((date % ${DAY_MS}) + ${DAY_MS}) % ${DAY_MS}`;

interface Chunk {
    changed: number;
    next: number | undefined;
}

// Chunks walk rowid, the insertion order, so their pages sit together (3x faster than by id).
// Spans come from the chunk's own rows inside its transaction, so a row written since the pass
// began still finds one. `filed` holds the UTC days already in the temp table.
function refileChunk(
    db: Database,
    table: "transactions" | "transfers",
    zone: LedgerZone,
    filed: Set<number>,
    after: number | undefined
): Chunk {
    const rows = sql.identifier(table);
    const from = after === undefined ? sql`1` : sql`${rows}.rowid > ${after}`;
    const last = db.get<{ last: number | null }>(
        sql`SELECT max(rowid) AS last FROM (SELECT rowid FROM ${rows} WHERE ${from} ORDER BY rowid LIMIT ${CHUNK})`
    )?.last;
    if (last === null || last === undefined) {
        return { changed: 0, next: undefined };
    }
    const inChunk = sql`${from} AND ${rows}.rowid <= ${last}`;
    const utcDays = db
        .all<{ utcDay: number }>(sql`SELECT DISTINCT ${utcDayOf} AS utcDay FROM ${rows} WHERE ${inChunk}`)
        .map(({ utcDay }) => utcDay)
        .filter((utcDay) => !filed.has(utcDay));
    if (utcDays.length > 0) {
        db.run(sql`INSERT INTO temp.refile_pieces SELECT value ->> 0, value ->> 1, value ->> 2, value ->> 3
            FROM json_each(${JSON.stringify(filingPieces(utcDays, zone.offsetAt))})`);
    }
    db.run(sql`UPDATE ${rows} SET day = piece.day, month = piece.month FROM temp.refile_pieces AS piece
        WHERE ${inChunk}
        AND piece.start = (SELECT max(start) FROM temp.refile_pieces WHERE start <= ${rows}.date)
        AND (${rows}.day != piece.day OR ${rows}.month != piece.month)`);
    const changed = db.get<{ changed: number }>(sql`SELECT changes() AS changed`)?.changed ?? 0;
    for (const utcDay of utcDays) {
        filed.add(utcDay);
    }
    return { changed, next: last };
}

const batch = Effect.fn("RefileDays.batch")(function* batch<A, E>(db: Database, write: Effect.Effect<A, E>) {
    const start = performance.now();
    const result = yield* transaction(db, write, failed);
    const ms = performance.now() - start;
    yield* Effect.sleep(UI_YIELD);
    return { ms, result };
});

const dropPieces = (db: Database) => Effect.sync(() => db.run(sql`DROP TABLE IF EXISTS temp.refile_pieces`));

export const refileDays = Effect.fn("RefileDays.refileDays")(
    function* refileDays(db: Database, fixedZone: LedgerZone | null) {
        // Only the isolated benchmark and fixtures pin a zone. The watcher follows the ledger between batches.
        const readZone = () => (fixedZone ? Effect.succeed(fixedZone) : ledgerZoneOf(db));
        const { timeZone } = yield* readZone();
        let changed = 0;
        let maxBatchMs = 0;
        if (timeZone === null || (yield* Meta.get(db, "dayZone")) === timeZone) {
            return { changed, maxBatchMs };
        }
        // Never a zone name, so an interrupted pass looks incomplete to every zone. A restore mid-pass
        // removes it, and the pass then leaves the zone unstamped for the queued one to redo.
        const pending = `refiling:${timeZone}`;
        yield* Meta.set(db, "dayZone", pending);
        yield* dropPieces(db);
        db.run(sql`CREATE TEMP TABLE refile_pieces (start INTEGER PRIMARY KEY, end INTEGER NOT NULL,
            day INTEGER NOT NULL, month INTEGER NOT NULL)`);
        const filed = new Set<number>();
        for (const table of ["transactions", "transfers"] as const) {
            let after: number | undefined;
            do {
                const cursor: number | undefined = after;
                const { ms, result } = yield* batch(
                    db,
                    Effect.gen(function* write() {
                        const zone = yield* readZone();
                        if (zone.timeZone !== timeZone) {
                            return null;
                        }
                        return yield* Effect.try({
                            catch: failed,
                            try: (): Chunk => refileChunk(db, table, zone, filed, cursor),
                        });
                    })
                );
                if (result === null) {
                    return { changed, maxBatchMs };
                }
                maxBatchMs = Math.max(maxBatchMs, ms);
                changed += result.changed;
                after = result.next;
            } while (after !== undefined);
        }
        yield* transaction(
            db,
            Effect.gen(function* stamp() {
                if ((yield* readZone()).timeZone === timeZone && (yield* Meta.get(db, "dayZone")) === pending) {
                    yield* Meta.set(db, "dayZone", timeZone);
                }
            }),
            failed
        );
        return { changed, maxBatchMs };
    },
    (effect, db) => Effect.ensuring(effect, dropPieces(db))
);

// Both zone keys are bookkeeping, outside the settings stream. Subscribe before the initial read so
// a switch during a long re-file queues another pass on the same ledger.
export function watchLedgerDays(db: Database, watch: Watch<string>) {
    return signals((changed) => {
        const stop = watch((table) => {
            if (table === "appMeta") {
                changed();
            }
        });
        changed();
        return stop;
    }).pipe(Stream.runForEach(() => refileDays(db, null).pipe(warnAndContinue("Failed to re-file ledger days"))));
}
