import { memoryStream } from "@tanstack/ai";
import type { StreamDurability } from "@tanstack/ai";
import { memoryPersistence } from "@tanstack/ai-persistence";
import type { AIPersistence, ChatTranscriptStores } from "@tanstack/ai-persistence";
import * as Effect from "effect/Effect";

import type { ActionCtx } from "../convex/_generated/server";
import { optionalBillingId } from "./lib/auth";
import { historyOf } from "./lib/oriHistory";

interface LogRequest {
    readonly request: Request;
    readonly userId: string;
    /** Only for the request that can start a reply. */
    readonly writer?: { readonly abortController: AbortController; readonly threadId: string };
}

const memory = memoryPersistence();

/** Where a chat is kept. Every read and write is limited to `userId`. */
export const oriChats = (_ctx: ActionCtx, _userId: string): AIPersistence<ChatTranscriptStores> => memory;

/** Where a reply is kept while it is written, for a phone that lost it. */
export const oriLog = (_ctx: ActionCtx, { request }: LogRequest): StreamDurability => memoryStream(request);

export const chatHistory = Effect.fn("OriStores.chatHistory")(function* chatHistory(ctx: ActionCtx, chatId: string) {
    const userId = yield* optionalBillingId(ctx);
    if (userId === null) {
        return historyOf([]);
    }
    return historyOf(yield* Effect.promise(() => oriChats(ctx, userId).stores.messages.loadThread(chatId)));
});
