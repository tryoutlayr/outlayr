import { DAY_MS, filedOn } from "@outlayr/money/ledger-zone";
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
const UI_YIELD = Duration.millis(1);

export class RefileDaysError extends Schema.TaggedError<RefileDaysError>()("RefileDaysError", {
    cause: Schema.Defect(),
}) {}

const failed = (cause: unknown) => new RefileDaysError({ cause });

type Piece = [start: number, end: number, day: number, month: number];

function firstOffsetChange(from: number, to: number, offset: number, offsetAt: OffsetAt) {
    let [low, high] = [from, to];
    while (high - low > 1) {
        const mid = Math.floor((low + high) / 2);
        [low, high] = offsetAt(mid) === offset ? [mid, high] : [low, mid];
    }
    return high;
}

// Spans of instants that share a filing. Inside one, the offset holds and no local midnight passes,
// so the wall date and its filing do too; a few thousand spans replace a JS call per row.
export function filingPieces(utcDays: readonly number[], offsetAt: OffsetAt): Piece[] {
    const pieces: Piece[] = [];
    for (const from of utcDays) {
        const until = from + DAY_MS;
        let start = from;
        while (start < until) {
            const offset = offsetAt(start);
            let end = Math.min(until, (Math.floor((start + offset) / DAY_MS) + 1) * DAY_MS - offset);
            if (offsetAt(end - 1) !== offset) {
                end = firstOffsetChange(start, end - 1, offset, offsetAt);
            }
            const { day, month } = filedOn(start, offsetAt);
            const last = pieces.at(-1);
            if (last?.[1] === start && last[2] === day && last[3] === month) {
                last[1] = end;
            } else {
                pieces.push([start, end, day, month]);
            }
            start = end;
        }
    }
    return pieces;
}

function loadPieces(db: Database, zone: LedgerZone) {
    const utcDays = db
        .all<{ utcDay: number }>(
            sql`SELECT DISTINCT date - ((date % ${DAY_MS}) + ${DAY_MS}) % ${DAY_MS} AS utcDay
                FROM (SELECT date FROM transactions UNION ALL SELECT date FROM transfers) ORDER BY utcDay`
        )
        .map(({ utcDay }) => utcDay);
    db.run(sql`DROP TABLE IF EXISTS temp.refile_pieces`);
    db.run(sql`CREATE TEMP TABLE refile_pieces (start INTEGER PRIMARY KEY, end INTEGER NOT NULL,
        day INTEGER NOT NULL, month INTEGER NOT NULL)`);
    db.run(sql`INSERT INTO temp.refile_pieces SELECT value ->> 0, value ->> 1, value ->> 2, value ->> 3
        FROM json_each(${JSON.stringify(filingPieces(utcDays, zone.offsetAt))})`);
}

// Rows whose UTC day had no piece were written after the scan, by a writer already filing in this zone.
interface Chunk {
    changed: number;
    next: string | undefined;
}

function refileChunk(db: Database, table: "transactions" | "transfers", after: string): Chunk {
    const rows = sql.identifier(table);
    const last = db.get<{ id: string | null }>(
        sql`SELECT max(id) AS id FROM (SELECT id FROM ${rows} WHERE id > ${after} ORDER BY id LIMIT ${CHUNK})`
    )?.id;
    if (last === null || last === undefined) {
        return { changed: 0, next: undefined };
    }
    db.run(sql`UPDATE ${rows} SET day = piece.day, month = piece.month FROM temp.refile_pieces AS piece
        WHERE ${rows}.id > ${after} AND ${rows}.id <= ${last}
        AND piece.start = (SELECT max(start) FROM temp.refile_pieces WHERE start <= ${rows}.date)
        AND ${rows}.date < piece.end AND (${rows}.day != piece.day OR ${rows}.month != piece.month)`);
    const changed = db.get<{ changed: number }>(sql`SELECT changes() AS changed`)?.changed ?? 0;
    return { changed, next: last };
}

const batch = Effect.fn("RefileDays.batch")(function* batch<A>(db: Database, run: () => A) {
    const start = performance.now();
    const result = yield* transaction(db, Effect.try({ catch: failed, try: run }), failed);
    const ms = performance.now() - start;
    yield* Effect.sleep(UI_YIELD);
    return { ms, result };
});

export const refileDays = Effect.fn("RefileDays.refileDays")(
    function* refileDays(db: Database, zone: LedgerZone) {
        let changed = 0;
        let maxBatchMs = 0;
        if (zone.timeZone === null || (yield* Meta.get(db, "dayZone")) === zone.timeZone) {
            return { changed, maxBatchMs };
        }
        // If interrupted and switched back, the previous zone must not look complete either.
        yield* Meta.remove(db, ["dayZone"]);
        maxBatchMs = (yield* batch(db, () => loadPieces(db, zone))).ms;
        for (const table of ["transactions", "transfers"] as const) {
            let after: string | undefined = "";
            while (after !== undefined) {
                const cursor: string = after;
                const { ms, result } = yield* batch(db, (): Chunk => refileChunk(db, table, cursor));
                maxBatchMs = Math.max(maxBatchMs, ms);
                changed += result.changed;
                after = result.next;
            }
        }
        yield* Meta.set(db, "dayZone", zone.timeZone);
        return { changed, maxBatchMs };
    },
    (effect, db) =>
        Effect.ensuring(
            effect,
            Effect.sync(() => db.run(sql`DROP TABLE IF EXISTS temp.refile_pieces`))
        )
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
    }).pipe(
        Stream.runForEach(() =>
            ledgerZoneOf(db).pipe(
                Effect.flatMap((zone) => refileDays(db, zone)),
                warnAndContinue("Failed to re-file ledger days")
            )
        )
    );
}
