import * as Predicate from "effect/Predicate";

import { components, internal } from "../../convex/_generated/api";
import type { Doc } from "../../convex/_generated/dataModel";
import type { ActionCtx, MutationCtx, QueryCtx } from "../../convex/_generated/server";
import type { authComponent } from "./betterAuth";

type Ctx = ActionCtx | MutationCtx | QueryCtx;
type AuthUser = NonNullable<Awaited<ReturnType<typeof authComponent.getAnyUserById>>>;

// Convex evaluates a function's whole module graph on every call, so `authComponent` here would load all of Better Auth
// into every query. `session` is ours, from the patch, because the component's own `adapter` loads it too.
export const authUserById = async (ctx: Ctx, userId: string): Promise<AuthUser | null> =>
    await ctx.runQuery(components.betterAuth.session.userById, { userId });

// A prepared job can still be cancelled. The cap in prepare limits the full set, so no page can hide a later job.
export const deletionStarted = (job: Pick<Doc<"accountDeletionJobs">, "phase">) => job.phase !== "prepared";

export async function isDeleting(ctx: QueryCtx, userId: string) {
    const jobs = await ctx.db
        .query("accountDeletionJobs")
        .withIndex("by_userId", (q) => q.eq("userId", userId))
        .collect();
    return jobs.some(deletionStarted);
}

// Completion unlinks the job, so a late callback also needs proof the user still exists.
export async function liveAuthUser(ctx: QueryCtx, userId: string) {
    return (await isDeleting(ctx, userId)) ? null : await authUserById(ctx, userId);
}

async function resolveSessionUser(ctx: Ctx, purpose: "access" | "prepareDeletion"): Promise<AuthUser | null> {
    const identity = await ctx.auth.getUserIdentity();
    const sessionId = identity?.["sessionId"];
    if (!identity || !Predicate.isString(sessionId)) {
        return null;
    }
    if (purpose === "access") {
        // In actions, completion can unlink the job between reads. Check the session last so its deletion still wins.
        const deleting =
            "db" in ctx
                ? await isDeleting(ctx, identity.subject)
                : await ctx.runQuery(internal.accountDeletion.isDeleting, { userId: identity.subject });
        if (deleting) {
            return null;
        }
    }
    return await ctx.runQuery(components.betterAuth.session.activeUser, {
        at: Date.now(),
        sessionId,
        userId: identity.subject,
    });
}

/** An unexpired token may outlive its session, and a new session can appear mid-deletion. */
export const sessionUser = (ctx: Ctx) => resolveSessionUser(ctx, "access");

// Only prepare can trade a fresh sign-in for a lost deletion secret.
export const sessionUserIgnoringDeletion = (ctx: MutationCtx) => resolveSessionUser(ctx, "prepareDeletion");
