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

const CHUNK = 1000;
const DAYS_PER_SLICE = 128;
const TABLES = ["transactions", "transfers"] as const;
type Table = (typeof TABLES)[number];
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

// Chunks walk rowid, the insertion order, so their pages sit together (3x faster than by id).
function readChunk(db: Database, table: Table, filed: Set<number>, after: number | undefined) {
    const rows = sql.identifier(table);
    const from = after === undefined ? sql`1` : sql`${rows}.rowid > ${after}`;
    const last = db.get<{ last: number | null }>(
        sql`SELECT max(rowid) AS last FROM (SELECT rowid FROM ${rows} WHERE ${from} ORDER BY rowid LIMIT ${CHUNK})`
    )?.last;
    if (last === null || last === undefined) {
        return null;
    }
    const inChunk = sql`${from} AND ${rows}.rowid <= ${last}`;
    const utcDays = db
        .all<{ utcDay: number }>(sql`SELECT DISTINCT ${utcDayOf} AS utcDay FROM ${rows} WHERE ${inChunk}`)
        .map(({ utcDay }) => utcDay)
        .filter((utcDay) => !filed.has(utcDay));
    return { inChunk, last, utcDays };
}

function insertPieces(db: Database, utcDays: number[], offsetAt: OffsetAt, filed: Set<number>) {
    db.run(sql`INSERT INTO temp.refile_pieces SELECT value ->> 0, value ->> 1, value ->> 2, value ->> 3
        FROM json_each(${JSON.stringify(filingPieces(utcDays, offsetAt))})`);
    for (const utcDay of utcDays) {
        filed.add(utcDay);
    }
}

// Bound the DISTINCT reads too, even for a ledger with many rows on very few days.
function* precompute(db: Database, offsetAt: OffsetAt, filed: Set<number>) {
    for (const table of TABLES) {
        let after: number | undefined;
        for (;;) {
            const chunk = readChunk(db, table, filed, after);
            if (!chunk) {
                break;
            }
            after = chunk.last;
            const { utcDays } = chunk;
            yield;
            const [first] = utcDays;
            if (filed.size === 0 && first !== undefined) {
                // Give the first cold Intl lookup a turn of its own.
                offsetAt(first);
                yield;
            }
            for (let i = 0; i < utcDays.length; i += DAYS_PER_SLICE) {
                insertPieces(db, utcDays.slice(i, i + DAYS_PER_SLICE), offsetAt, filed);
                yield;
            }
        }
    }
}

interface Chunk {
    changed: number;
    next: number | undefined;
}

function refileChunk(
    db: Database,
    table: Table,
    zone: LedgerZone,
    filed: Set<number>,
    after: number | undefined
): Chunk {
    // A row written since precomputation can introduce a day missing from the temp table.
    const chunk = readChunk(db, table, filed, after);
    if (!chunk) {
        return { changed: 0, next: undefined };
    }
    const { inChunk, last, utcDays } = chunk;
    if (utcDays.length > 0) {
        insertPieces(db, utcDays, zone.offsetAt, filed);
    }
    const rows = sql.identifier(table);
    db.run(sql`UPDATE ${rows} SET day = piece.day, month = piece.month FROM temp.refile_pieces AS piece
        WHERE ${inChunk}
        AND piece.start = (SELECT max(start) FROM temp.refile_pieces WHERE start <= ${rows}.date)
        AND (${rows}.day != piece.day OR ${rows}.month != piece.month)`);
    const changed = db.get<{ changed: number }>(sql`SELECT changes() AS changed`)?.changed ?? 0;
    return { changed, next: last };
}

const dropPieces = (db: Database) => Effect.sync(() => db.run(sql`DROP TABLE IF EXISTS temp.refile_pieces`));

const runPass = Effect.fn("RefileDays.runPass")(
    function* runPass(db: Database, fixedZone: LedgerZone | null, pause: Effect.Effect<void>) {
        // Only the isolated benchmark and fixtures pin a zone. The watcher follows the ledger between batches.
        const readZone = () => (fixedZone ? Effect.succeed(fixedZone) : ledgerZoneOf(db));
        const { timeZone, offsetAt } = yield* readZone();
        if (timeZone === null || (yield* Meta.get(db, "dayZone")) === timeZone) {
            return null;
        }
        // Never a zone name, so an interrupted pass looks incomplete to every zone. A restore mid-pass
        // removes it, and the pass then leaves the zone unstamped for the queued one to redo.
        const pending = `refiling:${timeZone}`;
        yield* Meta.set(db, "dayZone", pending);
        yield* dropPieces(db);
        db.run(sql`CREATE TEMP TABLE refile_pieces (start INTEGER PRIMARY KEY, end INTEGER NOT NULL,
            day INTEGER NOT NULL, month INTEGER NOT NULL)`);
        const filed = new Set<number>();
        const slices = precompute(db, offsetAt, filed);
        for (;;) {
            yield* pause;
            if ((yield* readZone()).timeZone !== timeZone) {
                return 0;
            }
            if (yield* Effect.try({ catch: failed, try: () => slices.next().done })) {
                break;
            }
        }
        let changed = 0;
        for (const table of TABLES) {
            let after: number | undefined;
            do {
                const cursor: number | undefined = after;
                const result = yield* transaction(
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
                    }),
                    failed
                );
                yield* pause;
                if (result === null) {
                    return changed;
                }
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
        return changed;
    },
    (effect, db) => Effect.ensuring(effect, dropPieces(db))
);

export const refileDays = Effect.fn("RefileDays.refileDays")(function* refileDays(
    db: Database,
    fixedZone: LedgerZone | null
) {
    let start = performance.now();
    let maxBatchMs = 0;
    const pause = Effect.gen(function* pause() {
        maxBatchMs = Math.max(maxBatchMs, performance.now() - start);
        yield* Effect.sleep(UI_YIELD);
        start = performance.now();
    });
    const changed = yield* runPass(db, fixedZone, pause);
    if (changed === null) {
        return { changed: 0, maxBatchMs: 0 };
    }
    return { changed, maxBatchMs: Math.max(maxBatchMs, performance.now() - start) };
});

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
