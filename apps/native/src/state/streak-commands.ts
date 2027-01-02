import * as Effect from "effect/Effect";

import { AppMetaError, Meta } from "@/data/app-meta-core";
import type { Database } from "@/db/client";
import { transaction } from "@/db/transaction";
import { posthog } from "@/lib/posthog";

import { createCommand } from "./atom-command";

interface NothingSpentInput {
    confirmed: boolean;
    /** `YYYY-MM-DD` in the ledger's zone. */
    day: string;
    db: Database;
    /** Where it was confirmed, for analytics. */
    from?: { surface: "log" | "streak"; today: boolean };
}

const setNothingSpent = Effect.fn("Streak.setNothingSpent")(function* setNothingSpent({
    confirmed,
    day,
    db,
    from,
}: NothingSpentInput) {
    const changed = yield* transaction(
        db,
        Effect.gen(function* write() {
            const days = new Set(yield* Meta.get(db, "nothingSpentDays"));
            if (days.has(day) === confirmed) {
                return false;
            }
            if (confirmed) {
                days.add(day);
            } else {
                days.delete(day);
            }
            yield* Meta.set(db, "nothingSpentDays", [...days].sort());
            return true;
        }),
        (cause) => new AppMetaError({ cause, key: "nothingSpentDays", operation: "set" })
    );
    if (changed && confirmed && from !== undefined) {
        posthog?.capture("nothing_spent_confirmed", { day: from.today ? "today" : "past", surface: from.surface });
    }
});

export const setNothingSpentCommand = createCommand({ execute: setNothingSpent, label: "streak:nothing-spent" });
