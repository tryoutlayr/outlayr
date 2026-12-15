import { filedOn } from "@outlayr/money/ledger-zone";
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

const BATCH = 1000;
const UI_YIELD = Duration.millis(1);

export class RefileDaysError extends Schema.TaggedError<RefileDaysError>()("RefileDaysError", {
    cause: Schema.Defect(),
}) {}

const failed = (cause: unknown) => new RefileDaysError({ cause });

interface FiledRow {
    id: string;
    date: number;
    day: number;
    month: number;
}

function refileBatch(db: Database, table: "transactions" | "transfers", zone: LedgerZone, after: string | undefined) {
    const where = after === undefined ? sql.empty() : sql`WHERE id > ${after}`;
    const rows = db.all<FiledRow>(
        sql`SELECT id, date, day, month FROM ${sql.identifier(table)} ${where} ORDER BY id LIMIT ${BATCH}`
    );
    const moved: [id: string, day: number, month: number][] = [];
    for (const row of rows) {
        const { day, month } = filedOn(row.date, zone.offsetAt);
        if (day !== row.day || month !== row.month) {
            moved.push([row.id, day, month]);
        }
    }
    // One statement per batch: a native call per row cost ~250µs on an emulator.
    if (moved.length > 0) {
        db.run(sql`UPDATE ${sql.identifier(table)} SET day = moved.value ->> 1, month = moved.value ->> 2
            FROM json_each(${JSON.stringify(moved)}) AS moved WHERE ${sql.identifier(table)}.id = moved.value ->> 0`);
    }
    return { changed: moved.length, next: rows.length === BATCH ? rows.at(-1)?.id : undefined };
}

export const refileDays = Effect.fn("RefileDays.refileDays")(function* refileDays(db: Database, zone: LedgerZone) {
    let changed = 0;
    let maxBatchMs = 0;
    if (zone.timeZone === null || (yield* Meta.get(db, "dayZone")) === zone.timeZone) {
        return { changed, maxBatchMs };
    }

    // If interrupted and switched back, the previous zone must not look complete either.
    yield* Meta.remove(db, ["dayZone"]);
    for (const table of ["transactions", "transfers"] as const) {
        let after: string | undefined;
        do {
            const cursor = after;
            const start = performance.now();
            const batch = yield* transaction(
                db,
                Effect.try({ catch: failed, try: () => refileBatch(db, table, zone, cursor) }),
                failed
            );
            maxBatchMs = Math.max(maxBatchMs, performance.now() - start);
            changed += batch.changed;
            after = batch.next;
            if (after !== undefined || table === "transactions") {
                yield* Effect.sleep(UI_YIELD);
            }
        } while (after !== undefined);
    }
    yield* Meta.set(db, "dayZone", zone.timeZone);
    return { changed, maxBatchMs };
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
    }).pipe(
        Stream.runForEach(() =>
            ledgerZoneOf(db).pipe(
                Effect.flatMap((zone) => refileDays(db, zone)),
                warnAndContinue("Failed to re-file ledger days")
            )
        )
    );
}
