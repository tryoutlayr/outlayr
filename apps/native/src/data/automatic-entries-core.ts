import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";

import type { Database } from "@/db/client";
import { transaction } from "@/db/transaction";
import { migrateEntries, switchEntries } from "@/domain/automatic-entries";
import type { AutomaticLedger } from "@/domain/automatic-entries";

import { AppMetaError, Meta } from "./app-meta-core";

export const readEntries = Effect.fn("Entries.read")(function* readEntries(db: Database, now: number) {
    const state = yield* Meta.get(db, "automaticEntries");
    if (state !== null) {
        return state;
    }
    return migrateEntries(yield* Meta.get(db, "syncAccountSubject"), yield* Meta.get(db, "autologUsage"), now);
});

// This transaction shares the queue used to file an alert. It never waits for the network.
export function updateEntries(db: Database, change: (state: AutomaticLedger) => AutomaticLedger) {
    return transaction(
        db,
        Effect.gen(function* update() {
            const before = yield* Meta.get(db, "automaticEntries");
            const after = change(before ?? (yield* readEntries(db, yield* Clock.currentTimeMillis)));
            if (before !== after) {
                yield* Meta.set(db, "automaticEntries", after);
            }
            return after;
        }),
        (cause) => new AppMetaError({ cause, key: "automaticEntries", operation: "set" })
    );
}

export const activateEntries = (db: Database, owner: string | null) =>
    updateEntries(db, (state) => switchEntries(state, owner));
