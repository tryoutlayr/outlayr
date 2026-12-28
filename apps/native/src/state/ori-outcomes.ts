import { api } from "@outlayr/backend/convex/_generated/api";
import * as Effect from "effect/Effect";

import { useLiveQuery } from "@/data/live-query";
import {
    chatGone,
    layOver,
    outcomesArrived,
    recordOutcomes,
    unsentOutcomes,
    unsentQuery,
    unsentThreads,
} from "@/data/ori-outcomes-core";
import type { OriChat, OriOutcome } from "@/data/ori-outcomes-core";
import type { Database } from "@/db/client";
import { oriOutcomes } from "@/db/schema";
import { cloudMutation, reachableUserId } from "@/lib/convex";

import { logged } from "./entry-save";

export { layOver, outcomesArrived, unsentOutcomes } from "@/data/ori-outcomes-core";
export type { OriChat, OriOutcome } from "@/data/ori-outcomes-core";

const NOTHING: readonly OriOutcome[] = [];

/** What became of the changes of a chat. `server` is `outcomes` of `api.oriChats.get`, undefined until it is read. */
export function useOriOutcomes(
    db: Database,
    chat: OriChat,
    server: readonly OriOutcome[] | undefined
): readonly OriOutcome[] {
    const unsent = useLiveQuery(oriOutcomes, () => unsentQuery(db, chat), [db, chat.threadId, chat.userId]);
    return layOver(server ?? NOTHING, unsent);
}

const sendChat = Effect.fn("OriOutcomes.sendChat")(function* sendChat(db: Database, chat: OriChat) {
    // Each pass reads what the one before left. A chat the server does not know can leave rows for later.
    for (;;) {
        const outcomes = unsentOutcomes(db, chat);
        // A mutation started signed in as someone else would name this person's chat to them.
        if (outcomes.length === 0 || reachableUserId() !== chat.userId) {
            return;
        }
        const answer = yield* cloudMutation(api.oriChats.reportOutcomes, { outcomes, threadId: chat.threadId });
        if (answer === "gone") {
            yield* chatGone(db, chat, outcomes);
            return;
        }
        yield* outcomesArrived(db, chat, outcomes);
    }
});

/** Sends what is waiting to the person's chats. Safe to repeat, and to run while another one is still sending. */
export const sendOutcomes = Effect.fn("OriOutcomes.send")(function* sendOutcomes(db: Database) {
    const userId = reachableUserId();
    if (userId === null) {
        return;
    }
    yield* Effect.all(
        unsentThreads(db, userId).map((threadId) =>
            logged("Failed to send what became of Ori's changes")(sendChat(db, { threadId, userId }))
        ),
        { concurrency: "unbounded", discard: true }
    );
}, logged("Failed to read what became of Ori's changes"));

/** After a save, which must not wait for it. */
export const sendOutcomesSoon = (db: Database) => Effect.forkDetach(sendOutcomes(db));

/** Dismissed changes, which are not offered again. One that was saved stays saved. */
export const dropChanges = Effect.fn("OriOutcomes.drop")(function* dropChanges(
    db: Database,
    chat: OriChat,
    changeIds: readonly string[]
) {
    yield* recordOutcomes(
        db,
        chat,
        changeIds.map((changeId) => ({ changeId, outcome: "dropped" }))
    );
    yield* sendOutcomesSoon(db);
});
