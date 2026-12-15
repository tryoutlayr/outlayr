import * as Effect from "effect/Effect";

import { internal } from "../../convex/_generated/api";
import type { ActionCtx as ConvexActionCtx } from "../../convex/_generated/server";
import { ActionCtx } from "../_generated/services";

export type LateWriteCtx = Pick<ConvexActionCtx, "runQuery" | "scheduler">;

export async function eraseIfDeleted(ctx: LateWriteCtx, userId: string) {
    if (!(await ctx.runQuery(internal.accountDeletion.isLive, { userId }))) {
        // A timed-out create may commit after the first sweep. Each pass has its own bounded retries.
        const args = { attempt: 1, userId };
        await ctx.scheduler.runAfter(0, internal.accountDeletion.eraseLateWrites, args);
        await ctx.scheduler.runAfter(15 * 60 * 1000, internal.accountDeletion.eraseLateWrites, args);
    }
}

// A timeout can still leave a customer upstream. Check after the attempt, including on failure.
export const afterUpstreamWrite = (userId: string) =>
    Effect.ensuring(ActionCtx.pipe(Effect.flatMap((ctx) => Effect.promise(() => eraseIfDeleted(ctx, userId)))));
