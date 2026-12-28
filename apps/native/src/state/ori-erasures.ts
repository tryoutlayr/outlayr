import { api } from "@outlayr/backend/convex/_generated/api";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { useMeta } from "@/data/app-meta";
import { Meta } from "@/data/app-meta-core";
import type { MetaValue } from "@/data/app-meta-registry";
import { dropOutcomesUntil, failed } from "@/data/ori-outcomes-core";
import { profileRegistry } from "@/data/profile-registry";
import { tombstoneProfiles } from "@/data/whole-erase";
import type { Database } from "@/db/client";
import { transaction } from "@/db/transaction";
import { authClient, storedCookie } from "@/lib/auth-client";
import { cloudMutation, reachableUserId } from "@/lib/convex";
import { requestSyncNudge } from "@/lib/sync-nudge";
import { openOriChat } from "@/screens/ori-chats/open-chat";

import { logged } from "./entry-save";
import { forgetUnsent } from "./ori-unsent";

type Erasure = MetaValue<"oriChatErasures">[number];

/** The server's time is taken for the time of its answer, so a slow answer would misplace the moment. */
const CLOCK_TIMEOUT = "5 seconds";
const ERASE_TIMEOUT = "30 seconds";
const NEXT_PAGE = "1 second";
const SESSION_TIMEOUT = "10 seconds";

class SessionUnknown extends Schema.TaggedError<SessionUnknown>()("SessionUnknown", { cause: Schema.Defect() }) {}

const isSame = (one: Erasure, other: Erasure) =>
    one.userId === other.userId && one.guestId === other.guestId && one.askedAt === other.askedAt;

/** In one transaction, so an erase asked for while another one ends is not lost. */
const changeErasures = Effect.fn("OriErasures.change")(function* changeErasures(
    registry: Database,
    change: (erasures: readonly Erasure[]) => readonly Erasure[]
) {
    yield* transaction(
        registry,
        Effect.flatMap(Meta.get(registry, "oriChatErasures"), (erasures) =>
            Meta.set(registry, "oriChatErasures", change(erasures))
        ),
        failed
    );
});

export interface Eraser {
    /** Only an account has a ledger on the server. A guest there has chats and nothing else. */
    readonly isAccount: boolean;
    readonly userId: string;
}

/**
 * Whose data an erase is about, or null when the server has nobody's. Fails when that can't be known, so an erase never
 * says it took what it did not ask for.
 */
export const whoErases = Effect.fn("OriErasures.who")(function* whoErases(
    db: Database,
    { accountId, billingId }: { readonly accountId: string | null; readonly billingId: string | null }
) {
    if (billingId !== null) {
        return { isAccount: accountId !== null, userId: billingId } satisfies Eraser;
    }
    // A phone that kept the cookie but not the session: signed in, but only the server can say as whom.
    const client = authClient;
    if (client !== null && storedCookie() !== "") {
        const { data, error } = yield* Effect.tryPromise(() => client.getSession()).pipe(
            Effect.timeout(SESSION_TIMEOUT)
        );
        if (error) {
            return yield* new SessionUnknown({ cause: error });
        }
        if (data) {
            return { isAccount: data.user.isAnonymous !== true, userId: data.user.id } satisfies Eraser;
        }
    }
    // Signed out, with the ledger of an account still here. It goes out once that account signs in again.
    const adopted = yield* Meta.get(db, "ledgerAdoption");
    return adopted === null ? null : ({ isAccount: true, userId: adopted } satisfies Eraser);
});

/** Keeps that the person wants what they have by now erased, for as long as the server can't be told. */
export const askErasure = Effect.fn("OriErasures.ask")(function* askErasure({ isAccount, userId }: Eraser) {
    const askedAt = yield* Clock.currentTimeMillis;
    // Personal, the ledger every profile of this phone can open.
    yield* changeErasures(profileRegistry(), (erasures) => [
        // This one covers what an earlier one still had to erase.
        ...erasures.filter((erasure) => erasure.userId !== userId || erasure.guestId !== undefined),
        { askedAt, before: null, everything: isAccount, userId },
    ]);
    const open = openOriChat.get();
    forgetUnsent(userId, open.kind === "chat" ? open.threadId : null);
    if (open.kind === "chat") {
        openOriChat.startNew();
    }
});

/** The chats of a guest move to the account they sign in to, and so does what the guest had asked to erase. */
export const bringErasures = Effect.fn("OriErasures.bring")(function* bringErasures(guestId: string, userId: string) {
    const registry = profileRegistry();
    const isGuests = (erasure: Erasure) => erasure.userId === guestId && erasure.guestId === undefined;
    if ((yield* Meta.get(registry, "oriChatErasures")).some(isGuests)) {
        yield* changeErasures(registry, (erasures) =>
            erasures.map((erasure) => (isGuests(erasure) ? { ...erasure, guestId, userId } : erasure))
        );
    }
});

/** When it was asked, on the server's clock. This phone's own can be hours off, but it measures a wait well enough. */
const momentOf = Effect.fn("OriErasures.moment")(function* momentOf(registry: Database, erasure: Erasure) {
    if (erasure.before !== null) {
        return erasure.before;
    }
    const serverTime = yield* cloudMutation(api.oriChats.serverTime).pipe(Effect.timeout(CLOCK_TIMEOUT));
    const before = serverTime - Math.max(0, (yield* Clock.currentTimeMillis) - erasure.askedAt);
    yield* changeErasures(registry, (erasures) =>
        erasures.map((other) => (isSame(other, erasure) ? { ...other, before } : other))
    );
    return before;
});

/** Asks again while the answer is `null` or `false`. Null when someone else is signed in by then. */
const untilErased = Effect.fn("OriErasures.untilErased")(function* untilErased<A, E>(
    userId: string,
    ask: Effect.Effect<A, E>
) {
    for (;;) {
        // A mutation started signed in as someone else would erase what is theirs.
        if (reachableUserId() !== userId) {
            return null;
        }
        const answer = yield* ask.pipe(Effect.timeout(ERASE_TIMEOUT));
        if (answer !== null && answer !== false) {
            return answer;
        }
        yield* Effect.sleep(NEXT_PAGE);
    }
});

const erase = Effect.fn("OriErasures.erase")(function* erase(db: Database, erasure: Erasure) {
    const registry = profileRegistry();
    const { askedAt, everything, guestId, userId } = erasure;
    const before = yield* momentOf(registry, erasure);
    if (everything === true) {
        const shared = yield* untilErased(userId, cloudMutation(api.dataErasure.erase, { before }));
        if (shared === null) {
            return;
        }
        yield* tombstoneProfiles(registry, askedAt, shared);
    }
    if ((yield* untilErased(userId, cloudMutation(api.oriChats.removeAll, { before, guestId }))) === null) {
        return;
    }
    // Not before: until its chat is gone, only this says that a change was already saved.
    yield* dropOutcomesUntil(db, userId, askedAt);
    yield* changeErasures(registry, (erasures) => erasures.filter((other) => !isSame(other, erasure)));
    if (everything === true) {
        // No pull could run until now, and nothing else wakes the sync for what the other devices wrote since.
        yield* Effect.sync(requestSyncNudge);
    }
}, logged("Failed to erase what the person asked to"));

/** Asks the server for what is waiting, only as the person who wanted it. Safe to repeat. */
export const settleErasures = Effect.fn("OriErasures.settle")(function* settleErasures(db: Database) {
    for (const erasure of yield* Meta.get(profileRegistry(), "oriChatErasures")) {
        if (reachableUserId() === erasure.userId) {
            yield* erase(db, erasure);
        }
    }
}, logged("Failed to read which chats with Ori to erase"));

/** Whether a chat is one the person erased and the server still has. */
export function useErasedChats(userId: string | null): (chat: { startedAt: number }) => boolean {
    const erasures = useMeta(profileRegistry(), "oriChatErasures");
    const until = Math.max(
        0,
        // A guest's chats can't be told from the account's own here, and those are not erased.
        ...erasures.flatMap(({ askedAt, before, guestId, ...erasure }) =>
            erasure.userId === userId && guestId === undefined ? [before ?? askedAt] : []
        )
    );
    return ({ startedAt }) => startedAt < until;
}
