import { expandPage } from "@outlayr/backend/confect/lib/compactSync";
import { api } from "@outlayr/backend/convex/_generated/api";
import type { FunctionReturnType } from "convex/server";
import { ConvexError } from "convex/values";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { owedErasers } from "@/data/owed-erase";
import type { PullFn, PushFn } from "@/data/sync-engine-core";
import { profileArgs } from "@/domain/profiles";

import { activeProfileId } from "./active-profile";
import { CloudError } from "./cloud-error";
import { cloudRuntime } from "./cloud-runtime";
import { cloudMutation, cloudQuery, currentCloudAccount, isCloudAccount, reachableUserId } from "./convex";
import { activeLedgerIsJoined, requestJoinedReconcile } from "./joined-profiles";

export interface SyncTransport {
    pull: PullFn;
    push: PushFn;
}

const NOT_PROFILE_MEMBER = "NOT_PROFILE_MEMBER";

const decodeCode = Schema.decodeUnknownOption(Schema.Struct({ code: Schema.String }));

export const membershipLost = (error: CloudError) =>
    error.cause instanceof ConvexError &&
    Option.exists(decodeCode(error.cause.data), (data) => data.code === NOT_PROFILE_MEMBER);

// The transport cannot import state, so the runtime atom that owns reconciliation listens for this signal.
const noteMembershipLost = (error: CloudError) =>
    Effect.sync(() => {
        if (membershipLost(error) && activeLedgerIsJoined()) {
            requestJoinedReconcile();
        }
    });

// A null answer means the server dropped this device's session, so the cached account must be re-checked too.
const nudgeSessionCheck = () => {
    if (isCloudAccount()) {
        cloudRuntime?.authClient.$store.notify("$sessionSignal");
    }
};

const watched = <A>(call: Effect.Effect<A | null, CloudError>) =>
    call.pipe(
        Effect.tap((answer) => (answer === null ? Effect.sync(nudgeSessionCheck) : Effect.void)),
        Effect.tapError(noteMembershipLost)
    );

const PULL_PATH = "sync:pullSinceV2";

type PulledPage = NonNullable<FunctionReturnType<typeof api.sync.pullSinceV2>>;

type PullAnswer = Effect.Success<ReturnType<PullFn>>;

/**
 * A moment of the server's on this phone's clock, which can be hours off. Taken before the question, so a slow answer
 * makes it earlier: a capture from just before an erase is kept, and never a new one lost.
 */
const onThisPhone = Effect.fn("CloudSync.onThisPhone")(function* onThisPhone(at: number) {
    const asked = yield* Clock.currentTimeMillis;
    return at - (yield* cloudMutation(api.oriChats.serverTime)) + asked;
});

// A page that cannot be unpacked must fail the pull: an empty answer would look caught up and adopt nothing.
const expandPulledPage = (answer: PulledPage | null): Effect.Effect<PullAnswer, CloudError> =>
    answer === null
        ? Effect.succeed(null)
        : Effect.try({
              catch: (cause) => new CloudError({ cause, kind: "query", path: PULL_PATH }),
              // The generated page's rows are readonly; the engine's PullFn takes a mutable one.
              try: () => {
                  const { erasedAt, ...page } = expandPage(answer);
                  return {
                      ...page,
                      ...(erasedAt !== undefined && { erased: { at: erasedAt, here: onThisPhone(erasedAt) } }),
                      rows: [...page.rows],
                  };
              },
          });

// What the person erased would come down again from a server that has not heard of it.
const eraseFirst = Effect.suspend(() => {
    const owed = activeLedgerIsJoined() ? [] : owedErasers();
    if (owed.length === 0) {
        return Effect.void;
    }
    const userId = reachableUserId();
    return userId === null || owed.includes(userId)
        ? Effect.fail(new CloudError({ cause: new Error("An erase goes first"), kind: "query", path: PULL_PATH }))
        : Effect.void;
});

/**
 * The server ages a row by how far this clock is from its own. Convex sends a push again once it reconnects, as whoever
 * is signed in by then, so it names the account it is from.
 */
const push = (args: Parameters<PushFn>[0], profileId: string | undefined) =>
    watched(
        Clock.currentTimeMillis.pipe(
            Effect.flatMap((sentAt) => {
                const accountId = currentCloudAccount();
                return cloudMutation("sync:pushV2", {
                    ...args,
                    ...(accountId !== null && { accountId }),
                    sentAt,
                    ...profileArgs(profileId),
                });
            })
        )
    );

export function syncTransport(): SyncTransport {
    return {
        pull: (args) =>
            eraseFirst.pipe(
                Effect.andThen(
                    watched(
                        cloudQuery(api.sync.pullSinceV2, {
                            compact: 2,
                            cursor: args.cursor,
                            limit: args.limit,
                            ...(args.tables && { tables: [...args.tables] }),
                            ...profileArgs(activeProfileId()),
                        })
                    )
                ),
                Effect.flatMap(expandPulledPage)
            ),
        push: (args) => push(args, activeProfileId()),
    };
}

/** A move writes into another profile's ledger, so its outbox must push as that profile, not the open one. */
export function pushTransportFor(profileId: string | undefined): PushFn {
    return (args) => push(args, profileId);
}

const isWatermark = Schema.is(Schema.Finite);

export function watchSyncWatermark(onWatermark: (watermark: number) => void): () => void {
    if (cloudRuntime === null) {
        return () => undefined;
    }
    const watch = cloudRuntime.convex.watchQuery(api.sync.currentSeq, profileArgs(activeProfileId()));
    return watch.onUpdate(() => {
        try {
            const watermark = watch.localQueryResult();
            if (isWatermark(watermark)) {
                onWatermark(watermark);
            }
        } catch {
            // Refused while signed out; the same socket delivers a value once a token is set, so stay subscribed.
        }
    });
}
