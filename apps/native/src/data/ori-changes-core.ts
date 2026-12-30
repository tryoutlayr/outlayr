import { uuidV5 } from "@outlayr/money/uuid5";
import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";

import type { Database } from "@/db/client";
import { accounts, budgets, mainBudget, outsideMoves, savingsGoals, transactions, transfers } from "@/db/schema";
import { transaction } from "@/db/transaction";
import { RowIds } from "@/domain/ids";

import { failed, recordOutcomes, settledHere } from "./ori-outcomes-core";
import type { OriChat } from "./ori-outcomes-core";

/** The change of a chat that a save carries out. */
export interface OriChange {
    changeId: string;
    chat: OriChat;
    /**
     * What it is about in the ledger, when the change could be about several: the loan a payment is for. Never where it
     * stood in a list, as another phone may list others before it.
     */
    target?: string;
}

/** A change that a form was opened to finish. Whose chat it is comes from the session, never from the link. */
export interface OriSeed {
    changeId: string;
    threadId: string;
}

// Never change: a device with another namespace would enter again what the others already saved.
const CHANGE_NAMESPACE = "7d0c6f0a-52a1-4e0b-9d4e-3c1f8a96b2d7";

/** The first row of a change is in one of these, under the slot `newId` is given there. */
const SLOTS = { accounts, budgets, mainBudget, outsideMoves, savingsGoals, transactions, transfers };

const rowId = ({ changeId, chat, target = "" }: OriChange, slot: string, nth: number) =>
    uuidV5([chat.threadId, changeId, target, slot, nth].join(":"), CHANGE_NAMESPACE);

/** Gives the rows of one save the ids any other device would give them, and keeps count of what it gave. */
export function changeRowIds(change: OriChange) {
    const made: string[] = [];
    const given = new Map<string, number>();
    const next = (slot: string) => {
        const nth = given.get(slot) ?? 0;
        given.set(slot, nth + 1);
        const id = rowId(change, slot, nth);
        made.push(id);
        return id;
    };
    return { made, next };
}

/** The rows a save of the change left here, on this phone or on another one, deleted ones included. */
export const enteredRows = (db: Database, change: OriChange): string[] =>
    Object.entries(SLOTS).flatMap(([slot, table]) =>
        db.all<{ id: string }>(sql`SELECT id FROM ${table} WHERE id = ${rowId(change, slot, 0)}`).map(({ id }) => id)
    );

/** The same by its outcome too: a write that joined it with others left the rows under the ids of another change. */
const settledRows = (db: Database, change: OriChange): string[] => [
    ...new Set([...enteredRows(db, change), ...(settledHere(db, change.chat).get(change.changeId) ?? [])]),
];

/**
 * Saves what a change proposes as one row, unless a save of it is already here. A deleted row counts too: its deletion
 * would win over a second save on every device. Without a change it is only the write.
 */
export const enterChange = Effect.fn("OriChanges.enter")(function* enterChange<E, R>(
    db: Database,
    change: OriChange | undefined,
    write: Effect.Effect<string, E, R>
) {
    if (change === undefined) {
        return { already: false, id: yield* write };
    }
    const { changeId, chat } = change;
    return yield* transaction(
        db,
        Effect.gen(function* enter() {
            const found = yield* Effect.try({ catch: failed, try: () => settledRows(db, change) });
            const [entered] = found;
            if (entered !== undefined) {
                yield* recordOutcomes(db, chat, [{ changeId, outcome: "saved", rowIds: found }]);
                return { already: true, id: entered };
            }
            const rows = changeRowIds(change);
            const id = yield* write.pipe(Effect.provideService(RowIds, rows.next));
            yield* recordOutcomes(db, chat, [{ changeId, outcome: "saved", rowIds: [...new Set([id, ...rows.made])] }]);
            return { already: false, id };
        }),
        failed
    );
});

/**
 * The same for a change that adds several, each with its own target: all of them or none. `proposed` are the targets of
 * all, the ones left out too, as another phone may have saved any of them. A write that answers null added nothing.
 */
export const enterParts = Effect.fn("OriChanges.enterParts")(function* enterParts<E, R>(
    db: Database,
    { changeId, chat }: OriChange,
    proposed: readonly string[],
    parts: readonly { target: string; write: Effect.Effect<string | null, E, R> }[]
) {
    return yield* transaction(
        db,
        Effect.gen(function* enter() {
            const found = yield* Effect.try({
                catch: failed,
                try: () => proposed.flatMap((target) => settledRows(db, { changeId, chat, target })),
            });
            const ids: string[] = [];
            const made: string[] = [];
            if (found.length === 0) {
                for (const { target, write } of parts) {
                    const rows = changeRowIds({ changeId, chat, target });
                    const id = yield* write.pipe(Effect.provideService(RowIds, rows.next));
                    if (id !== null) {
                        ids.push(id);
                        made.push(...rows.made);
                    }
                }
            }
            const rowIds = [...new Set([...found, ...ids, ...made])];
            if (rowIds.length > 0) {
                yield* recordOutcomes(db, chat, [{ changeId, outcome: "saved", rowIds }]);
            }
            return { already: found.length > 0, ids };
        }),
        failed
    );
});
