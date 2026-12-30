import * as Effect from "effect/Effect";

import type { MutationCtx, QueryCtx } from "../convex/_generated/server";
import { liveAuthUser } from "./lib/authUser";

export const findLink = (db: QueryCtx["db"], guestId: string) =>
    Effect.promise(() =>
        db
            .query("guestLinks")
            .withIndex("by_guestId", (q) => q.eq("guestId", guestId))
            .unique()
    );

const liveUser = (ctx: MutationCtx, userId: string) => Effect.promise(() => liveAuthUser(ctx, userId));

/**
 * Who a request may write as, or null when its person is gone. A guest can sign in while their reply is still being
 * written, and from then on it belongs to the account. `userId` must come from a session, never from an argument.
 */
export const writerOf = Effect.fn("GuestLinks.writerOf")(function* writerOf(ctx: MutationCtx, userId: string) {
    const user = yield* liveUser(ctx, userId);
    if (user !== null && user.isAnonymous !== true) {
        return { kind: "account" as const, userId };
    }
    const link = yield* findLink(ctx.db, userId);
    if (link === null) {
        return user === null ? null : { kind: "guest" as const, userId };
    }
    const { accountId, unwanted } = link;
    return unwanted || (yield* liveUser(ctx, accountId)) === null
        ? null
        : { guestId: userId, kind: "signedIn" as const, userId: accountId };
});
