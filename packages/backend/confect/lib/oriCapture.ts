import type { StreamDurability } from "@tanstack/ai";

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
