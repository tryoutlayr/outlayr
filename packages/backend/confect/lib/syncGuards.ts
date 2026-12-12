import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";

import refs from "../_generated/refs";
import { DatabaseReader, DatabaseWriter, Scheduler } from "../_generated/services";
import accountDeletionJobsTable from "../_generated/tables/accountDeletionJobs";
import syncStateTable from "../_generated/tables/syncState";
import { AccountDeleting } from "../sync";

// The session and Pro outlive `purgeUserBatch` by up to a retried RevenueCat call, and a push in that window writes
// rows for a user id no purge path can find again. `prepared` is allowed: the owner may yet cancel.
export const refuseWhileDeleting = Effect.fn("Sync.refuseWhileDeleting")(function* refuseWhileDeleting(userId: string) {
    const reader = yield* DatabaseReader;
    // Every job, not a page: a page could bury the refusing job. `accountDeletion.prepare` caps the set per user.
    const jobs = yield* reader
        .table(accountDeletionJobsTable)
        .index("by_userId", (q) => q.eq("userId", userId))
        .collect();
    if (jobs.some((job) => job.phase !== "prepared")) {
        return yield* new AccountDeleting();
    }
});

export const seqCounter = Effect.fn("Sync.seqCounter")(function* seqCounter(userId: string) {
    const reader = yield* DatabaseReader;
    const writer = yield* DatabaseWriter;
    const state = yield* reader
        .table(syncStateTable)
        .get("by_user", userId)
        .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));
    // Starts at 1 so a cursor of 0 means "nothing read yet".
    const nextSeq = state?.nextSeq ?? 1;
    return {
        advanceTo: Effect.fn("Sync.advanceTo")(function* advanceTo(next: number, moved?: readonly number[]) {
            if (next <= nextSeq) {
                return;
            }
            if (!state) {
                yield* writer.table(syncStateTable).insert({ nextSeq: next, userId });
                return;
            }
            const projection = state.accountProjection;
            // A write wholly inside the live window cannot change the opening behind it.
            const unchanged =
                projection &&
                projection.through === nextSeq - 1 &&
                moved?.every(
                    (at) =>
                        at >= projection.since && projection.openings?.some((opening) => at < opening.since) !== true
                );
            yield* writer.table(syncStateTable).patch(state._id, {
                nextSeq: next,
                ...(unchanged && { accountProjection: { ...projection, through: next - 1 } }),
            });
            if (state.cells && !state.cells.building && !moved?.length) {
                yield* (yield* Scheduler).runAfter(Duration.zero, refs.internal.ledgerCells.project, { userId });
            }
        }),
        cells: state?.cells,
        nextSeq,
    };
});
