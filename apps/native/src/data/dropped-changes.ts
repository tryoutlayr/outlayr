import { compareVersions } from "@outlayr/backend/confect/lib/syncOrder";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import type { Database } from "@/db/client";
import { outbox } from "@/db/schema";
import { transaction } from "@/db/transaction";

import { localRows, readAccountLog, rowKey } from "./adoption-engine-core";
import { Meta } from "./app-meta-core";
import type { LocalValue, PullFn } from "./sync-engine-core";
import { SYNCED_SPECS, SYNCED_TABLES } from "./sync-tables";

class DroppedChangesError extends Schema.TaggedError<DroppedChangesError>()("DroppedChangesError", {
    cause: Schema.Defect(),
}) {
    override get message(): string {
        return "Queueing dropped changes failed";
    }
}

const failed = (cause: unknown) => new DroppedChangesError({ cause });

const epoch = (value: LocalValue | undefined) => (value instanceof Date ? value.getTime() : null);

/**
 * Earlier builds emptied the queue when sync went off, so a joined ledger can hold changes nothing would send. Goes by
 * the order the server uses: a tie is a row it already has, which can be another member's, and a loss is an older copy.
 */
export const queueDroppedChanges = Effect.fn("DroppedChanges.queue")(function* queueDroppedChanges(
    db: Database,
    pull: PullFn
) {
    if (yield* Meta.get(db, "droppedChangesQueued")) {
        return;
    }
    const log = yield* readAccountLog(pull);
    const enqueuedAt = yield* DateTime.nowAsDate;
    yield* transaction(
        db,
        Effect.gen(function* write() {
            for (const table of SYNCED_TABLES) {
                const { syncedIds } = SYNCED_SPECS[table];
                for (const [localId, row] of yield* localRows(db, table)) {
                    if (syncedIds !== undefined && !syncedIds.includes(localId)) {
                        continue;
                    }
                    const mine = {
                        deletedAt: epoch(row.deletedAt),
                        restoredAt: epoch(row.restoredAt),
                        updatedAt: epoch(row.updatedAt) ?? 0,
                    };
                    const theirs = log.get(rowKey(table, localId));
                    // What nobody edited carries no time, such as the currency a new ledger starts with.
                    if (theirs === undefined ? mine.updatedAt > 0 : compareVersions(mine, theirs) > 0) {
                        yield* Effect.tryPromise({
                            catch: failed,
                            try: () =>
                                db
                                    .insert(outbox)
                                    .values({ enqueuedAt, localId, tableName: table })
                                    .onConflictDoNothing(),
                        });
                    }
                }
            }
            // Last: this write is also what wakes the sync for what was queued.
            yield* Meta.set(db, "droppedChangesQueued", true);
        }),
        failed
    );
});
