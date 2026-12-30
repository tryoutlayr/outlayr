import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { findCategoryByName } from "@/data/categories-core";
import { changeRowIds, enteredRows } from "@/data/ori-changes-core";
import { failed, readCommitted, recordOutcomes, settledHere } from "@/data/ori-outcomes-core";
import type { OriChat, OriOutcome } from "@/data/ori-outcomes-core";
import type { Database } from "@/db/client";
import { targetOf } from "@/domain/ori-plan";
import type { PlanWrite } from "@/domain/ori-plan";

/** The ledger moved on after the plan was read, so it has to be read again before anything is written. */
export class OriPlanStale extends Schema.TaggedError<OriPlanStale>()("OriPlanStale", {}) {}

/**
 * The chat a plan was proposed in. `changes` says which of its changes each write carries out, in the same order. A
 * write that joins several lists them all, the one that won last, and they share what becomes of it.
 */
export interface OriPlanSource {
    changes: readonly (readonly string[])[];
    chat: OriChat;
}

interface PlannedWrite {
    changes: readonly string[];
    write: PlanWrite;
}

interface PlanStep {
    /** Gives the rows of the write the ids the same change would give them on another device. */
    rowIds: ((slot: string) => string) | null;
    write: PlanWrite;
}

/** The rows that were here already. Those a write adds are told by the ids it took. */
function rowsTouched(db: Database, write: PlanWrite): string[] {
    switch (write.do) {
        case "delete":
        case "edit": {
            return [write.item.id];
        }
        case "archiveAccount":
        case "renameAccount": {
            return [write.account.id];
        }
        case "addCategory": {
            const id = findCategoryByName(db, write.category.name, write.income);
            return id === null ? [] : [id];
        }
        case "renameCategory": {
            return [write.category.id];
        }
        case "budget":
        case "removeBudget": {
            return write.was === null ? [] : [write.was.id];
        }
        case "editGoal":
        case "removeGoal": {
            return [write.goal.id];
        }
        default: {
            return [];
        }
    }
}

const savedOutcome = ([changeId, rowIds]: readonly [string, readonly string[]]): OriOutcome => ({
    changeId,
    outcome: "saved",
    rowIds: [...rowIds],
});

/** The changes of a plan that were saved, undone or not, by the outcomes kept here and by the rows sync brought. */
function enteredChanges(db: Database, chat: OriChat, planned: readonly PlannedWrite[]) {
    const found = settledHere(db, chat);
    for (const { changes, write } of planned) {
        for (const changeId of changes) {
            const rows = enteredRows(db, { changeId, chat, target: targetOf(write) });
            if (rows.length > 0) {
                found.set(changeId, [...new Set([...(found.get(changeId) ?? []), ...rows])]);
            }
        }
    }
    return found;
}

const plannedWrites = (writes: readonly PlanWrite[], { changes }: OriPlanSource) =>
    writes.map((write, index): PlannedWrite => ({ changes: changes[index] ?? [], write }));

/**
 * Tells the screen what another phone saved, or it would build the refused plan again. Not in the save, which takes
 * back all it wrote.
 */
export const recordEntered = Effect.fn("OriPlan.recordEntered")(function* recordEntered(
    db: Database,
    writes: readonly PlanWrite[],
    source: OriPlanSource
) {
    const entered = yield* readCommitted(db, () => enteredChanges(db, source.chat, plannedWrites(writes, source)));
    yield* recordOutcomes(db, source.chat, [...entered].map(savedOutcome));
});

/**
 * Leaves out the writes that were already saved, on this phone or on another one. One that joins several changes is
 * refused when any of them was, as its fields come from all of them. `record` keeps what became of them, and has to
 * run in the transaction that writes the steps.
 */
export const readPlanSource = Effect.fn("OriPlan.readSource")(function* readPlanSource(
    db: Database,
    writes: readonly PlanWrite[],
    source: OriPlanSource | undefined
) {
    if (source === undefined) {
        const steps = writes.map((write): PlanStep => ({ rowIds: null, write }));
        return { already: [], record: Effect.succeed<OriOutcome[]>([]), steps };
    }
    const { chat } = source;
    const planned = plannedWrites(writes, source);
    if (planned.some(({ changes }) => changes.length === 0)) {
        return yield* failed(new Error("A write of the plan does not say which change it carries out"));
    }
    const entered = yield* Effect.try({ catch: failed, try: () => enteredChanges(db, chat, planned) });
    const isEntered = (changeId: string) => entered.has(changeId);
    if (planned.some(({ changes }) => changes.some(isEntered) && !changes.every(isEntered))) {
        return yield* new OriPlanStale();
    }
    const fresh = planned.flatMap(({ changes, write }) => {
        // The first one's ids: a phone that has not heard the rest saves it alone, and an undo has to reach that
        // row too.
        const [first] = changes;
        return first === undefined || isEntered(first)
            ? []
            : [{ changes, rows: changeRowIds({ changeId: first, chat, target: targetOf(write) }), write }];
    });
    const already = [...new Set(planned.flatMap(({ changes }) => changes))].filter(isEntered);
    const record = Effect.gen(function* recordPlan() {
        const saved = new Map<string, string[]>();
        for (const { changes, rows, write } of fresh) {
            const touched = yield* Effect.try({ catch: failed, try: () => rowsTouched(db, write) });
            for (const changeId of changes) {
                saved.set(changeId, [...(saved.get(changeId) ?? []), ...touched, ...rows.made]);
            }
        }
        const outcomes = [...saved].map(savedOutcome);
        const before = [...entered].filter(([changeId]) => already.includes(changeId)).map(savedOutcome);
        yield* recordOutcomes(db, chat, [...outcomes, ...before]);
        return outcomes;
    });
    const steps = fresh.map(({ rows, write }): PlanStep => ({ rowIds: rows.next, write }));
    return { already, record, steps };
});
