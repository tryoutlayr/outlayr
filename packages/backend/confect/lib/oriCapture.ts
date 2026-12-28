import type { StreamChunk, StreamDurability } from "@tanstack/ai";

import { AnswerNotStored } from "../oriChats.persistence";
import { StreamUnavailable } from "../oriStreamLog.adapter";
import { CHAT_GONE } from "./oriMessage";

/**
 * The log's `close` is the one step every reply reaches. When its first write is refused, the chat never starts and
 * none of its middleware runs, so this is what ends that run.
 */
export function replyLog(log: StreamDurability, end: () => Promise<null>): StreamDurability {
    // One error for every write refused: the library merges two different ones into one that has lost its `code`.
    let gone: Error | null = null;
    return {
        ...log,
        append: async (chunks) => {
            try {
                return await log.append(chunks);
            } catch (error) {
                if (error instanceof StreamUnavailable && error.reason === "refused") {
                    gone ??= Object.assign(error, { code: CHAT_GONE });
                    throw gone;
                }
                throw error;
            }
        },
        close: async () => {
            try {
                await log.close();
            } finally {
                await end();
            }
        },
    };
}

// The library tells the phone a reply finished also when storing its answer threw. Here such a reply fails instead, so
// nobody saves from an answer no other phone has, and its message can be sent again.
export async function* onlyStored(stream: AsyncIterable<StreamChunk>, stored: () => boolean) {
    for await (const chunk of stream) {
        if (chunk.type === "RUN_FINISHED" && !stored()) {
            throw new AnswerNotStored();
        }
        yield chunk;
    }
}
