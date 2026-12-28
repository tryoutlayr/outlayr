import { Workpool } from "@convex-dev/workpool";
import type { WorkId } from "@convex-dev/workpool";
import { v } from "convex/values";
import * as Effect from "effect/Effect";

import { components, internal } from "../convex/_generated/api";
import { internalAction } from "../convex/_generated/server";
import type { MutationCtx } from "../convex/_generated/server";
import type { Id } from "./_generated/id";
import { inbox } from "./lib/inbox";
import { runEdge } from "./lib/runEdge";

/**
 * One at a time: two at once could both take the provider's last free rule, and each would shift the list the other
 * is reading.
 */
export const addressPool = new Workpool(components.bankEmailAddressPool, {
    defaultRetryBehavior: { base: 3, initialBackoffMs: 5000, maxAttempts: 5 },
    maxParallelism: 1,
    retryActionsByDefault: true,
});

const REMOVAL_RETRY_MS = 60 * 60 * 1000;

// The types here are written out, because these functions are part of `internal`, which they use.

/** Comes back every hour until the row is gone, so it does not depend on the pool telling how a job ended. */
export const queueRemoval: (ctx: MutationCtx, removalId: Id<"bankEmailRemovals">) => Effect.Effect<void> = Effect.fn(
    "BankEmail.queueRemoval"
)(function* queueRemoval(ctx: MutationCtx, removalId: Id<"bankEmailRemovals">) {
    yield* Effect.promise((): Promise<WorkId> =>
        addressPool.enqueueAction(ctx, internal.bankEmail.removeAddress, { removalId })
    );
    yield* Effect.promise(() =>
        ctx.scheduler.runAfter(REMOVAL_RETRY_MS, internal.bankEmail.retryRemoval, { removalId })
    );
});

/**
 * Call this in the mutation that forgets a code, however the code is forgotten: the backend refuses its mail from
 * then on, and this row outlives the user's own until the provider has let go of the address.
 */
export const releaseCode: (ctx: MutationCtx, code: string) => Effect.Effect<void> = Effect.fn("BankEmail.releaseCode")(
    function* releaseCode(ctx: MutationCtx, code: string) {
        yield* queueRemoval(ctx, yield* Effect.promise(() => ctx.db.insert("bankEmailRemovals", { code })));
    }
);

// Only a fixed message is thrown: the pool keeps it, and the logs show it.
const orRetry = <A>(name: string, effect: Effect.Effect<A, { readonly reason: string }>) =>
    effect.pipe(Effect.catch(({ reason }) => Effect.die(new Error(`[bank email] ${name} failed: ${reason}`))));

export const registerAddress = internalAction({
    args: { addressId: v.id("bankEmailAddresses"), code: v.string() },
    handler: (ctx, args): Promise<null> =>
        runEdge(
            Effect.gen(function* register() {
                // Replaced or turned off while it waited its turn.
                if (!(yield* Effect.promise(() => ctx.runQuery(internal.bankEmail.wantsAddress, args)))) {
                    return null;
                }
                const result = yield* orRetry("register", inbox.register(args.code));
                return yield* Effect.promise(() => ctx.runMutation(internal.bankEmail.registered, { ...args, result }));
            })
        ),
    returns: v.null(),
});

export const removeAddress = internalAction({
    args: { removalId: v.id("bankEmailRemovals") },
    handler: (ctx, args): Promise<null> =>
        runEdge(
            Effect.gen(function* remove() {
                const code = yield* Effect.promise(() => ctx.runQuery(internal.bankEmail.removalCode, args));
                if (code === null) {
                    return null;
                }
                yield* orRetry("remove", inbox.remove(code));
                return yield* Effect.promise(() => ctx.runMutation(internal.bankEmail.removed, args));
            })
        ),
    returns: v.null(),
});
