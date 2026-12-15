import * as Effect from "effect/Effect";

import { internal } from "../../convex/_generated/api";
import type { ActionCtx as ConvexActionCtx } from "../../convex/_generated/server";
import { ActionCtx } from "../_generated/services";

export type LateWriteCtx = Pick<ConvexActionCtx, "runQuery" | "scheduler">;

export async function eraseIfDeleted(ctx: LateWriteCtx, userId: string) {
    if (!(await ctx.runQuery(internal.accountDeletion.isLive, { userId }))) {
        await ctx.scheduler.runAfter(0, internal.accountDeletion.eraseLateWrites, { attempt: 1, userId });
    }
}

// A timeout can still leave a customer upstream. Check after the attempt, including on failure.
export const afterUpstreamWrite = (userId: string) =>
    Effect.ensuring(ActionCtx.pipe(Effect.flatMap((ctx) => Effect.promise(() => eraseIfDeleted(ctx, userId)))));
