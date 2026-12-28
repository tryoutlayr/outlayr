import { occurrenceId } from "@outlayr/money/occurrence";
import { and, asc, eq, gt, isNull } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { tombstone } from "@/data/deletion-plan";
import { upfrontTransferId } from "@/data/installments-core";
import { refreshLogoCandidate } from "@/data/logo-backfill-state";
import type { OriChange } from "@/data/ori-changes-core";
import { getTransactionById } from "@/data/transactions-core";
import type { Database } from "@/db/client";
import { installmentPlans, transactions } from "@/db/schema";
import { transaction } from "@/db/transaction";

import { alongUndo } from "./ori-outcomes";

class UndoSavedEntryError extends Schema.TaggedError<UndoSavedEntryError>()("UndoSavedEntryError", {
    cause: Schema.Defect(),
}) {}

const failed = (cause: unknown) => new UndoSavedEntryError({ cause });

/**
 * Takes back a whole save at once: a transfer, or an entry with every charge its schedule filled in or the upfront its
 * installments began with. A foreground sweep can write those charges before the save does, so they are found here.
 */
export const undoSavedEntry = Effect.fn("SavedEntry.undo")(function* undoSavedEntry(db: Database, id: string) {
    const now = yield* DateTime.nowAsDate;
    yield* transaction(
        db,
        Effect.gen(function* write() {
            const first = getTransactionById(db, id);
            const later =
                first?.onceRecurring === true
                    ? yield* Effect.tryPromise({
                          catch: failed,
                          try: () =>
                              db
                                  .select({ date: transactions.date, id: transactions.id })
                                  .from(transactions)
                                  .where(
                                      and(
                                          eq(transactions.onceRecurring, true),
                                          gt(transactions.date, first.date),
                                          isNull(transactions.deletedAt)
                                      )
                                  )
                                  .orderBy(asc(transactions.date)),
                      })
                    : [];
            // A sweep past midnight continues from the newest charge, not from the first one.
            const saved = [id];
            for (let parent: string | undefined = id; parent !== undefined;) {
                const from: string = parent;
                const charges = later.filter((row) => row.id === occurrenceId(from, row.date));
                saved.push(...charges.map((row) => row.id));
                parent = charges.at(-1)?.id;
            }
            const orders = yield* Effect.tryPromise({
                catch: failed,
                try: () =>
                    db
                        .select({ id: installmentPlans.id })
                        .from(installmentPlans)
                        .where(eq(installmentPlans.transactionId, id)),
            });
            // Payments made on the order later are not the save's: that money did move, so they stay.
            saved.push(...orders.map((order) => upfrontTransferId(order.id)));
            for (const gone of saved) {
                yield* refreshLogoCandidate(db, gone, now.getTime());
                yield* tombstone(db, "row", gone, now);
            }
        }),
        failed
    );
});

/** The same for an entry saved from an Ori chat, which hears that its change was undone. */
export const undoSavedChange = (db: Database, id: string, { changeId, chat }: OriChange) =>
    alongUndo(db, chat, [{ changeId, outcome: "saved", rowIds: [id] }], undoSavedEntry(db, id));
