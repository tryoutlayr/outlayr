import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import type { Database } from "@/db/client";
import { transaction } from "@/db/transaction";

import { Meta } from "./app-meta-core";
import { isSyncEnabled } from "./sync-outbox-core";

export class SyncNoticeError extends Schema.TaggedError<SyncNoticeError>()("SyncNoticeError", {
    cause: Schema.Defect(),
}) {
    override get message(): string {
        return "Saving the sync notice failed";
    }
}

const failed = (cause: unknown) => new SyncNoticeError({ cause });

/** Puts "Sync is off" on the Log until the account answers. Reads again, since the screen can be behind a write. */
export const offerSyncNotice = Effect.fn("SyncNotice.offer")(function* offerSyncNotice(
    db: Database,
    accountId: string
) {
    yield* transaction(
        db,
        Effect.gen(function* offer() {
            const notices = yield* Meta.get(db, "syncOffNotice");
            if (notices[accountId] === undefined && !(yield* isSyncEnabled(db))) {
                yield* Meta.set(db, "syncOffNotice", { ...notices, [accountId]: "offered" });
            }
        }),
        failed
    );
});

/**
 * The choice and its note land together, or a choice cut short would be asked again. The note goes first: the engine
 * reads this connection too, and starts as soon as the choice opens the sync gate.
 */
export const withSyncNoticeAnswered = <E, R>(db: Database, accountId: string, choice: Effect.Effect<void, E, R>) =>
    transaction(
        db,
        Effect.gen(function* answer() {
            const notices = yield* Meta.get(db, "syncOffNotice");
            yield* Meta.set(db, "syncOffNotice", { ...notices, [accountId]: "answered" });
            yield* choice;
        }),
        failed
    );
