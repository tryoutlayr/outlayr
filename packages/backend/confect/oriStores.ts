import { convertMessagesToModelMessages } from "@tanstack/ai";
import type { UIMessage } from "@tanstack/ai";
import * as Effect from "effect/Effect";

import { internal } from "../convex/_generated/api";
import type { ActionCtx } from "../convex/_generated/server";
import { optionalBillingId } from "./lib/auth";
import { broughtBy, historyOf } from "./lib/oriHistory";
import { oriPersistence, questionOf } from "./oriChats.persistence";

/** Where a chat is kept. Every read and write is limited to `userId`. One per request. */
export const oriChats = (ctx: ActionCtx, userId: string, accepted?: Parameters<typeof oriPersistence>[3]) =>
    oriPersistence(ctx, userId, broughtBy, accepted);

/** What `accept` stores of a message: the row the library itself would write, so it finds nothing to write again. */
export const asAccepted = (question: UIMessage) =>
    convertMessagesToModelMessages([question]).map((message) => questionOf(message, broughtBy));

/**
 * The process writing a reply can die and leave its run open for good. Looked for outside the transaction that closes
 * it: a reply that is alive changes its log so often that a step reading both would keep losing to it.
 */
export const closeDeadRun = Effect.fn("OriStores.closeDeadRun")(function* closeDeadRun(
    ctx: ActionCtx,
    thread: { readonly threadId: string; readonly userId: string }
) {
    const run = yield* Effect.promise(() => ctx.runQuery(internal.oriChats.deadRun, thread));
    if (run !== null) {
        yield* Effect.promise(() => ctx.runMutation(internal.oriChats.bury, { run }));
    }
});

export const chatHistory = Effect.fn("OriStores.chatHistory")(function* chatHistory(ctx: ActionCtx, chatId: string) {
    const userId = yield* optionalBillingId(ctx);
    if (userId === null) {
        return historyOf([]);
    }
    return historyOf(yield* Effect.promise(() => oriChats(ctx, userId).stores.messages.loadThread(chatId)));
});
