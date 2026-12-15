import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Option from "effect/Option";

import { internal } from "../../convex/_generated/api";
import type { ActionCtx as ConvexActionCtx } from "../../convex/_generated/server";
import { ActionCtx } from "../_generated/services";

export type LateWriteCtx = Pick<ConvexActionCtx, "runQuery" | "scheduler">;

const CONFIRM_AFTER_MS = 15 * 60 * 1000;

export async function eraseIfDeleted(ctx: LateWriteCtx, userId: string, failed = false) {
    const args = { attempt: 1, userId };
    if (!(await ctx.runQuery(internal.accountDeletion.isLive, { userId }))) {
        await ctx.scheduler.runAfter(0, internal.accountDeletion.eraseLateWrites, args);
    } else if (!failed) {
        return;
    }
    // A failed or timed-out create may commit upstream later, even past a deletion that starts meanwhile.
    await ctx.scheduler.runAfter(CONFIRM_AFTER_MS, internal.accountDeletion.eraseLateWrites, args);
}

// A gateway error says nothing about whether the write landed upstream.
export const unsettled = (response: { readonly status: number }) => response.status >= 500;

// A timeout can still leave a customer upstream. Check after the attempt, including on failure or interruption.
export const afterUpstreamWrite =
    <A>(userId: string, uncertain?: (value: A) => boolean) =>
    <B extends A, E, R>(self: Effect.Effect<B, E, R>) =>
        self.pipe(
            Effect.onExit((exit) =>
                // Every Convex action provides the context; a plain unit run of an HTTP helper has nothing to check.
                Effect.serviceOption(ActionCtx).pipe(
                    Effect.flatMap(
                        Option.match({
                            onNone: () => Effect.void,
                            onSome: (ctx) => {
                                const failed =
                                    Exit.isFailure(exit) || (uncertain !== undefined && uncertain(exit.value));
                                return Effect.promise(() => eraseIfDeleted(ctx, userId, failed));
                            },
                        })
                    )
                )
            )
        );
