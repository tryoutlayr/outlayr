import { api } from "@outlayr/backend/convex/_generated/api";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import { useMeta } from "@/data/app-meta";
import { Meta } from "@/data/app-meta-core";
import type { MetaValue } from "@/data/app-meta-registry";
import { seededRows } from "@/data/categories-core";
import { openKept } from "@/data/kept-ledgers";
import { dropOutcomesUntil, failed } from "@/data/ori-outcomes-core";
import { profileRegistry } from "@/data/profile-registry";
import { getSyncAccountSubject } from "@/data/sync-outbox-core";
import { tombstoneProfiles } from "@/data/whole-erase";
import type { Database } from "@/db/client";
import { transaction } from "@/db/transaction";
import { runtimeLanguage } from "@/i18n/runtime";
import { authClient, storedCookie } from "@/lib/auth-client";
import { cloudMutation, cloudQuery, reachableUserId } from "@/lib/convex";
import { requestEraseCleanup } from "@/lib/erase-cleanup";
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
const FIRST_RETRY_MS = 5000;
const LAST_RETRY_MS = 300_000;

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

const changeErasure = (registry: Database, erasure: Erasure, change: Partial<Erasure>) =>
    changeErasures(registry, (erasures) =>
        erasures.map((other) => (isSame(other, erasure) ? { ...other, ...change } : other))
    );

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
    yield* changeErasure(registry, erasure, { before });
    return before;
});

const isOwed = (registry: Database, erasure: Erasure) =>
    // In its turn among the writes: they share one connection, which shows an erase that can still fail.
    transaction(registry, Meta.get(registry, "oriChatErasures"), failed).pipe(
        Effect.map((erasures) => erasures.some((other) => isSame(other, erasure)))
    );

/**
 * Asks until the answer is neither `null` nor `false`. Null when someone else is signed in by then, or when the person
 * asked for another erase, which covers this one.
 */
const untilErased = Effect.fn("OriErasures.untilErased")(function* untilErased<A, E>(
    registry: Database,
    erasure: Erasure,
    ask: Effect.Effect<A, E>
) {
    for (;;) {
        // The server refuses anyone else, so this only spares a call.
        if (reachableUserId() !== erasure.userId || !(yield* isOwed(registry, erasure))) {
            return null;
        }
        const answer = yield* ask.pipe(Effect.timeout(ERASE_TIMEOUT));
        if (answer !== null && answer !== false) {
            return answer;
        }
        yield* Effect.sleep(NEXT_PAGE);
    }
});

/** What the server took, taken here. False when it is not this person's phone to change any more. */
const takeProfiles = Effect.fn("OriErasures.takeProfiles")(function* takeProfiles(
    registry: Database,
    erasure: Erasure,
    shared: readonly string[]
) {
    const { askedAt, userId } = erasure;
    return yield* transaction(
        registry,
        Effect.gen(function* take() {
            // While the answer came someone else can have signed in, or the person asked again.
            if (reachableUserId() !== userId || !(yield* isOwed(registry, erasure))) {
                return false;
            }
            const owners = [yield* Meta.get(registry, "ledgerAdoption"), yield* getSyncAccountSubject(registry)];
            // Back on a phone that holds another person's ledger, and so their profiles.
            if (owners.every((owner) => owner === null || owner === userId)) {
                yield* tombstoneProfiles(registry, askedAt, shared);
            }
            yield* changeErasure(registry, erasure, { everything: false });
            return true;
        }),
        failed
    );
});

/** The ledger's half of an erase of everything. Answers up to when, once it is done and this phone can sync again. */
const eraseLedgers = Effect.fn("OriErasures.eraseLedgers")(function* eraseLedgers(
    registry: Database,
    erasure: Erasure,
    before: number
) {
    const { askedAt, userId } = erasure;
    const starters = seededRows(runtimeLanguage(), DateTime.toDate(DateTime.makeUnsafe(askedAt))).map(
        ({ id, name }) => ({ id, name })
    );
    const at = yield* untilErased(
        registry,
        erasure,
        cloudMutation(api.dataErasure.erase, { before, starters, userId })
    );
    if (at === null) {
        return null;
    }
    // The server never takes a moment that is still to come, and asking again must be for the one it took.
    yield* changeErasure(registry, erasure, { before: at });
    const shared = yield* untilErased(registry, erasure, cloudQuery(api.dataErasure.emptied, { before: at, userId }));
    if (shared === null || !(yield* takeProfiles(registry, erasure, shared))) {
        return null;
    }
    yield* Effect.sync(() => {
        requestEraseCleanup();
        // No pull could run until now, and nothing else wakes the sync for what the other devices wrote since.
        requestSyncNudge();
    });
    return at;
});

/** Not before the chat is gone: until then only this says that a change was already saved. */
const dropOutcomes = Effect.fn("OriErasures.dropOutcomes")(function* dropOutcomes(
    db: Database,
    { askedAt, userId }: Erasure
) {
    for (const ledger of new Set([db, ...(yield* openKept)])) {
        yield* dropOutcomesUntil(ledger, userId, askedAt);
    }
}, Effect.scoped);

const erase = Effect.fn("OriErasures.erase")(function* erase(db: Database, erasure: Erasure) {
    const registry = profileRegistry();
    const { everything, guestId, userId } = erasure;
    const asked = yield* momentOf(registry, erasure);
    const before = everything === true ? yield* eraseLedgers(registry, erasure, asked) : asked;
    if (before === null) {
        return;
    }
    const removeAll = cloudMutation(api.oriChats.removeAll, { before, guestId, userId });
    if ((yield* untilErased(registry, erasure, removeAll)) === null) {
        return;
    }
    yield* dropOutcomes(db, erasure);
    yield* changeErasures(registry, (erasures) => erasures.filter((other) => !isSame(other, erasure)));
});

const oneAtATime = Semaphore.makeUnsafe(1).withPermits(1);

/** Answers whether something the server could have done by now is still to do. */
const eraseOwed = Effect.fn("OriErasures.eraseOwed")(function* eraseOwed(db: Database) {
    const registry = profileRegistry();
    let isLeft = false;
    for (const erasure of yield* transaction(registry, Meta.get(registry, "oriChatErasures"), failed)) {
        if (reachableUserId() === erasure.userId) {
            const done = yield* Effect.exit(erase(db, erasure));
            if (Exit.isFailure(done)) {
                isLeft = true;
                yield* Effect.logError("Failed to erase what the person asked to", done.cause);
            }
        }
    }
    return isLeft;
}, oneAtATime);

let isRetrying = false;

/** Coming back online asks again by itself, but a server that failed gives no such sign. */
const keepAsking = Effect.fn("OriErasures.keepAsking")(function* keepAsking(db: Database) {
    let wait = FIRST_RETRY_MS;
    do {
        yield* Effect.sleep(wait);
        wait = Math.min(wait * 2, LAST_RETRY_MS);
    } while (yield* eraseOwed(db));
}, logged("Failed to ask again for what to erase"));

/** Asks the server for what is waiting, only as the person who wanted it. Safe to repeat. */
export const settleErasures = Effect.fn("OriErasures.settle")(function* settleErasures(db: Database) {
    if (!(yield* eraseOwed(db)) || isRetrying) {
        return;
    }
    isRetrying = true;
    yield* Effect.forkDetach(
        Effect.ensuring(
            keepAsking(db),
            Effect.sync(() => {
                isRetrying = false;
            })
        )
    );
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
