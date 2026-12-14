import { vOnCompleteValidator, Workpool } from "@convex-dev/workpool";
import type { RunResult } from "@convex-dev/workpool";
import { v } from "convex/values";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { components } from "../convex/_generated/api";
import { internalMutation } from "../convex/_generated/server";
import type { MutationCtx } from "../convex/_generated/server";
import type { Id } from "./_generated/id";
import { runTransactionEdge } from "./lib/runEdge";

const POOL_OPTIONS = {
    defaultRetryBehavior: { base: 2, initialBackoffMs: 1000, maxAttempts: 4 },
    maxParallelism: 5,
    retryActionsByDefault: true,
};

export const pool = new Workpool(components.emailPool, POOL_OPTIONS);

const decodeFailure = Schema.decodeUnknownOption(Schema.String);

function failureOf(result: RunResult) {
    if (result.kind === "failed") {
        return result.error;
    }
    if (result.kind === "canceled") {
        return "canceled";
    }
    return Option.getOrUndefined(decodeFailure(result.returnValue));
}

const settle = Effect.fn("EmailOutbox.settled")(function* settle(
    ctx: MutationCtx,
    emailId: Id<"outboundEmails">,
    result: RunResult
) {
    const row = yield* Effect.promise(() => ctx.db.get("outboundEmails", emailId));
    if (row === null) {
        return null;
    }
    yield* Effect.promise(() => ctx.db.delete("outboundEmails", emailId));
    const { expiry } = row;
    if (expiry !== undefined) {
        yield* Effect.promise(() => ctx.scheduler.cancel(expiry));
    }
    const failure = failureOf(result);
    if (failure === undefined) {
        return null;
    }
    yield* Effect.logError("[mail] not sent", failure);
    return null;
});

export const settled = internalMutation({
    args: vOnCompleteValidator(v.object({ emailId: v.id("outboundEmails") })),
    handler: (ctx, { context, result }) => runTransactionEdge(settle(ctx, context.emailId, result)),
    returns: v.null(),
});
