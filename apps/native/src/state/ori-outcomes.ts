import { api } from "@outlayr/backend/convex/_generated/api";
import * as Effect from "effect/Effect";

import { Meta } from "@/data/app-meta-core";
import { useLiveQuery } from "@/data/live-query";
import type { OriChange, OriSeed } from "@/data/ori-changes-core";
import {
    bringOutcomes,
    failed,
    forgetOutcomes,
    layOver,
    outcomesArrived,
    outcomesHere,
    outcomesUnknown,
    readCommitted,
    recordOutcomes,
    REPLY_LIMIT_MS,
    unsentOutcomes,
    unsentThreads,
} from "@/data/ori-outcomes-core";
import type { OriChat, OriOutcome } from "@/data/ori-outcomes-core";
import type { Database } from "@/db/client";
import { oriOutcomes } from "@/db/schema";
import { transaction } from "@/db/transaction";
import { storedCookie } from "@/lib/auth-client";
import { useAuthSession } from "@/lib/auth-session";
import { cloudMutation, connectedUserId, isCloudAccount, reachableUserId } from "@/lib/convex";

import { logged } from "./entry-save";
import { bringErasures, settleErasures } from "./ori-erasures";

export { layOver, outcomesArrived, unsentOutcomes } from "@/data/ori-outcomes-core";
export type { OriChat, OriOutcome } from "@/data/ori-outcomes-core";

/** A reply this late means the call is waiting for a connection. The rows stay, and sending them twice is harmless. */
const SEND_TIMEOUT = "30 seconds";

const NOTHING: readonly OriOutcome[] = [];

/** The pages of `api.oriChats.get` read so far, with the cursor of the last one. */
export interface ReadOutcomes {
    cursor: string | null;
    outcomes: readonly OriOutcome[];
}

export interface ChatOutcomes {
    /** False while the server may hold more: a change without an outcome is then not known to be waiting. */
    complete: boolean;
    outcomes: readonly OriOutcome[];
}

/** What became of the changes of a chat. `server` is undefined until it is read, and null when it has no such chat. */
export function useOriOutcomes(db: Database, chat: OriChat, server: ReadOutcomes | null | undefined): ChatOutcomes {
    const here = useLiveQuery(oriOutcomes, () => ({ all: () => outcomesHere(db, chat) }), [
        db,
        chat.threadId,
        chat.userId,
    ]);
    return {
        complete: server === null || server?.cursor === null,
        outcomes: layOver(server?.outcomes ?? NOTHING, here),
    };
}

/** When the reply that is running in a chat began. Only of this launch: the age of a report covers the rest. */
const replies = new Map<string, number>();

/** Holds the reports of a chat: the server learns what a reply proposed only when it ends. */
export const replyStarted = (threadId: string): void => {
    replies.set(threadId, Date.now());
};

/** Sends what was held, however the reply ended. */
export const replyEnded = Effect.fn("OriOutcomes.replyEnded")(function* replyEnded(db: Database, threadId: string) {
    replies.delete(threadId);
    yield* sendOutcomes(db);
});

// Limited, so a screen that never says the reply ended does not hold them for good.
const isReplying = (threadId: string) => Date.now() - (replies.get(threadId) ?? 0) < REPLY_LIMIT_MS;

/** The change a form was opened to finish, for its save. */
export function useSeededChange(seed: OriSeed | undefined): OriChange | undefined {
    const { billingId } = useAuthSession();
    return seed === undefined || billingId === null
        ? undefined
        : { changeId: seed.changeId, chat: { threadId: seed.threadId, userId: billingId } };
}

const sendChat = Effect.fn("OriOutcomes.sendChat")(function* sendChat(db: Database, chat: OriChat) {
    // Each pass reads what the one before left. What the server does not know can stay for later.
    for (;;) {
        const outcomes = yield* readCommitted(db, () => unsentOutcomes(db, chat));
        // A mutation started signed in as someone else would name this person's chat to them.
        if (outcomes.length === 0 || isReplying(chat.threadId) || reachableUserId() !== chat.userId) {
            return;
        }
        const answer = yield* cloudMutation(api.oriChats.reportOutcomes, { outcomes, threadId: chat.threadId }).pipe(
            Effect.timeout(SEND_TIMEOUT)
        );
        if (answer === "recorded") {
            yield* outcomesArrived(db, chat, outcomes);
        } else if (!(yield* outcomesUnknown(db, chat, outcomes))) {
            return;
        }
    }
});

/** Sends what is waiting to the person's chats. Safe to repeat, and to run while another one is still sending. */
export const sendOutcomes = Effect.fn("OriOutcomes.send")(function* sendOutcomes(db: Database) {
    const userId = reachableUserId();
    if (userId === null) {
        return;
    }
    const threads = yield* readCommitted(db, () => unsentThreads(db, userId));
    yield* Effect.all(
        threads.map((threadId) =>
            logged("Failed to send what became of Ori's changes")(sendChat(db, { threadId, userId }))
        ),
        { concurrency: "unbounded", discard: true }
    );
}, logged("Failed to read what became of Ori's changes"));

/** The chats of a guest move to the account they sign in to, and what became of their changes goes with them. */
const settleAccount = Effect.fn("OriOutcomes.settleAccount")(function* settleAccount(db: Database, userId: string) {
    const guestId = yield* Meta.get(db, "oriGuest");
    if (guestId !== null) {
        yield* bringErasures(guestId, userId);
        yield* bringOutcomes(db, guestId, userId);
    }
    yield* forgetOutcomes(db, [userId]);
    // Until a ledger is chosen the person can still leave what the guest did.
    if (guestId !== null && (yield* Meta.get(db, "ledgerAdoption")) === userId) {
        yield* Meta.remove(db, ["oriGuest"]);
    }
});

/** Asks until the server answers, and only as the account that chose it. Asking twice is harmless. */
const removeGuestChats = Effect.fn("OriOutcomes.removeGuestChats")(function* removeGuestChats(
    db: Database,
    guestId: string
) {
    yield* cloudMutation(api.oriChats.removeGuestChats, { guestId }).pipe(Effect.timeout(SEND_TIMEOUT));
    const left = yield* Meta.get(db, "oriGuestRemovals");
    yield* Meta.set(
        db,
        "oriGuestRemovals",
        left.filter((removal) => removal.guestId !== guestId)
    );
}, logged("Failed to erase the Ori chats of a guest"));

const removeGuests = Effect.fn("OriOutcomes.removeGuests")(function* removeGuests(db: Database) {
    for (const { accountId, guestId } of yield* Meta.get(db, "oriGuestRemovals")) {
        if (isCloudAccount() && reachableUserId() === accountId) {
            yield* removeGuestChats(db, guestId);
        }
    }
}, logged("Failed to read which guests to erase the Ori chats of"));

/** Runs the replacement of this ledger by the account's. Only once it is done do the guest's chats go too. */
export const leavingGuest = Effect.fn("OriOutcomes.leavingGuest")(function* leavingGuest<A, E, R>(
    db: Database,
    accountId: string,
    replace: Effect.Effect<A, E, R>
) {
    // Read first: once the account has a ledger, settling forgets the guest.
    const guestId = yield* Meta.get(db, "oriGuest");
    yield* replace;
    if (guestId !== null) {
        const removals = yield* Meta.get(db, "oriGuestRemovals");
        yield* Meta.set(db, "oriGuestRemovals", [...removals, { accountId, guestId }]);
        yield* Meta.remove(db, ["oriGuest"]);
    }
});

/** Forgets the outcomes of whoever had this phone before, then sends the ones of the person who has it now. */
export const settleOutcomes = Effect.fn("OriOutcomes.settle")(function* settleOutcomes(db: Database) {
    const userId = connectedUserId();
    if (userId !== null && isCloudAccount()) {
        yield* settleAccount(db, userId);
    } else if (userId !== null) {
        yield* Meta.set(db, "oriGuest", userId);
        yield* forgetOutcomes(db, [userId]);
    } else if (storedCookie() === "") {
        // Signed out, so whoever signs in next is not known to be the same person.
        yield* forgetOutcomes(db);
        yield* Meta.remove(db, ["oriGuest"]);
    }
    yield* removeGuests(db);
    yield* sendOutcomes(db);
    yield* settleErasures(db);
}, logged("Failed to settle what became of Ori's changes"));

/** After the ledger is settled with an account, which must not wait for it. */
export const settleOutcomesSoon = (db: Database) => Effect.forkDetach(settleOutcomes(db));

/** After a save, which must not wait for it. */
export const sendOutcomesSoon = (db: Database) => Effect.forkDetach(sendOutcomes(db));

/** Undoes what was saved and reports it, both or neither. */
export const alongUndo = Effect.fn("OriOutcomes.undo")(function* alongUndo<E, R>(
    db: Database,
    chat: OriChat,
    saved: readonly OriOutcome[],
    undo: Effect.Effect<void, E, R>
) {
    yield* transaction(
        db,
        Effect.andThen(
            undo,
            recordOutcomes(
                db,
                chat,
                saved.map(({ changeId, rowIds }) => ({ changeId, outcome: "undone", rowIds }))
            )
        ),
        failed
    );
    yield* sendOutcomesSoon(db);
});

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
