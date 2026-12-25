import * as Clock from "effect/Clock";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";

import { FunctionImpl, GroupImpl } from "./_generated/server";
import { DatabaseReader, DatabaseWriter, MutationCtx, MutationRunner, QueryRunner } from "./_generated/services";
import captureKeysTable from "./_generated/tables/captureKeys";
import enrichmentJobsTable from "./_generated/tables/enrichmentJobs";
import spec, { MAX_ID_LENGTH, MAX_KEY_LENGTH, MIN_KEY_LENGTH } from "./captureLookup.spec";
import { requireBillingId } from "./lib/auth";
import { capturePushRequest, DEVICE_TOKEN, isDeadToken, PUSH_SECRET, rejectionReason } from "./lib/capturePush";
import { apnsConfig } from "./lib/config";
import { dieAsConvexError } from "./lib/convexError";
import { insertJob, queueWork } from "./lib/queueJob";
import { refsTo } from "./lib/refsTo";
import { sha256Hex } from "./lib/sha256Hex";

const refs = refsTo({ captureLookup: spec });

// Convex actions have no HttpClient layer, so the runtime's own fetch is the transport.
const sendPush = (url: string, init: Parameters<typeof fetch>[1]) => fetch(url, init);

const deviceKey = Effect.fn("CaptureLookup.deviceKey")(function* deviceKey(userId: string, deviceId: string) {
    const reader = yield* DatabaseReader;
    return yield* reader
        .table(captureKeysTable)
        .get("by_user_and_device", userId, deviceId)
        .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));
});

const MAX_DEVICES = 10;

const register = FunctionImpl.make(
    spec,
    "register",
    Effect.fn("CaptureLookup.register")(
        function* register(args) {
            const ctx = yield* MutationCtx;
            const userId = yield* requireBillingId(ctx);
            const tooShort = args.key.length < MIN_KEY_LENGTH;
            if (tooShort || args.key.length > MAX_KEY_LENGTH || args.deviceId.length > MAX_ID_LENGTH) {
                return false;
            }
            const writer = yield* DatabaseWriter;
            const existing = yield* deviceKey(userId, args.deviceId);
            if (existing !== null) {
                yield* writer.table(captureKeysTable).delete(existing._id);
            }
            const keys = yield* Effect.promise(() =>
                ctx.db
                    .query("captureKeys")
                    .withIndex("by_userId", (q) => q.eq("userId", userId))
                    .take(2 * MAX_DEVICES)
            );
            // Older accounts can already exceed the cap. Leave one slot for this device.
            for (const key of keys.slice(0, Math.max(0, keys.length + 1 - MAX_DEVICES))) {
                yield* writer.table(captureKeysTable).delete(key._id);
            }
            const keyHash = yield* sha256Hex(args.key);
            yield* writer.table(captureKeysTable).insert({ deviceId: args.deviceId, keyHash, userId });
            return true;
        },
        Effect.catchTags({ Unauthenticated: dieAsConvexError }),
        Effect.orDie
    )
);

const revoke = FunctionImpl.make(
    spec,
    "revoke",
    Effect.fn("CaptureLookup.revoke")(
        function* revoke(args) {
            const ctx = yield* MutationCtx;
            const userId = yield* requireBillingId(ctx);
            const existing = yield* deviceKey(userId, args.deviceId);
            if (existing !== null) {
                const writer = yield* DatabaseWriter;
                yield* writer.table(captureKeysTable).delete(existing._id);
            }
            return null;
        },
        Effect.catchTags({ Unauthenticated: dieAsConvexError }),
        Effect.orDie
    )
);

const open = FunctionImpl.make(
    spec,
    "open",
    Effect.fn("CaptureLookup.open")(function* open({ captureId, keyHash, ...args }) {
        const reader = yield* DatabaseReader;
        const owner = yield* reader
            .table(captureKeysTable)
            .get("by_keyHash", keyHash)
            .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));
        if (owner === null) {
            return { kind: "unknownKey" as const };
        }
        const jobId =
            captureId.length === 0 || captureId.length > MAX_ID_LENGTH
                ? null
                : yield* insertJob(owner.userId, { ...args, deviceId: owner.deviceId, localId: captureId });
        const job =
            jobId === null
                ? null
                : yield* reader
                      .table(enrichmentJobsTable)
                      .get(jobId)
                      .pipe(Effect.catchTags({ GetByIdFailure: () => Effect.succeed(null) }));
        return job === null ? { kind: "refused" as const } : { job, kind: "open" as const };
    }, Effect.orDie)
);

const settle = FunctionImpl.make(
    spec,
    "settle",
    Effect.fn("CaptureLookup.settle")(function* settle(args) {
        if (args.final && args.result !== null) {
            const writer = yield* DatabaseWriter;
            yield* writer.table(enrichmentJobsTable).patch(args.jobId, { result: args.result, status: "done" });
            return null;
        }
        const ctx = yield* MutationCtx;
        yield* queueWork(ctx, args.jobId);
        return null;
    }, Effect.orDie)
);

const setPush = FunctionImpl.make(
    spec,
    "setPush",
    Effect.fn("CaptureLookup.setPush")(
        function* setPush({ deviceId, ...push }) {
            const ctx = yield* MutationCtx;
            const userId = yield* requireBillingId(ctx);
            const valid = PUSH_SECRET.test(push.secret) && DEVICE_TOKEN.test(push.token);
            const existing = valid && Option.isSome(yield* apnsConfig) ? yield* deviceKey(userId, deviceId) : null;
            if (existing === null) {
                return false;
            }
            yield* (yield* DatabaseWriter).table(captureKeysTable).patch(existing._id, { push });
            return true;
        },
        Effect.catchTags({ Unauthenticated: dieAsConvexError }),
        Effect.orDie
    )
);

const pushTarget = FunctionImpl.make(
    spec,
    "pushTarget",
    Effect.fn("CaptureLookup.pushTarget")(function* pushTarget({ deviceId, userId }) {
        return (yield* deviceKey(userId, deviceId))?.push ?? null;
    }, Effect.orDie)
);

const dropPush = FunctionImpl.make(
    spec,
    "dropPush",
    Effect.fn("CaptureLookup.dropPush")(function* dropPush({ deviceId, token, userId }) {
        const existing = yield* deviceKey(userId, deviceId);
        if (existing?.push?.token === token) {
            yield* (yield* DatabaseWriter).table(captureKeysTable).patch(existing._id, { push: undefined });
        }
        return null;
    }, Effect.orDie)
);

const push = FunctionImpl.make(
    spec,
    "push",
    Effect.fn("CaptureLookup.push")(
        function* push({ deviceId, userId, ...answer }) {
            const credentials = yield* apnsConfig;
            if (Option.isNone(credentials)) {
                return null;
            }
            const { runQuery } = yield* QueryRunner;
            const target = yield* runQuery(refs.internal.captureLookup.pushTarget, { deviceId, userId });
            if (target === null) {
                return null;
            }
            const nowSeconds = Math.floor((yield* Clock.currentTimeMillis) / 1000);
            const { reason, status } = yield* Effect.tryPromise(async () => {
                const { init, url } = await capturePushRequest(
                    { ...credentials.value, privateKey: Redacted.value(credentials.value.privateKey) },
                    target,
                    answer,
                    nowSeconds
                );
                const response = await sendPush(url, init);
                return {
                    reason: response.ok ? undefined : rejectionReason(await response.text()),
                    status: response.status,
                };
            });
            if (isDeadToken(status, reason)) {
                const { runMutation } = yield* MutationRunner;
                yield* runMutation(refs.internal.captureLookup.dropPush, { deviceId, token: target.token, userId });
            } else if (status !== 200) {
                yield* Console.warn(`[capture] push refused: ${status} ${reason ?? ""}`);
            }
            return null;
        },
        Effect.catchCause((cause) => Console.warn("[capture] push not sent", cause).pipe(Effect.as(null)))
    )
);

export default GroupImpl.make(spec).pipe(
    Layer.provide(register),
    Layer.provide(revoke),
    Layer.provide(open),
    Layer.provide(settle),
    Layer.provide(setPush),
    Layer.provide(pushTarget),
    Layer.provide(dropPush),
    Layer.provide(push),
    GroupImpl.finalize
);
