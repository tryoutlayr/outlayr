import type { StreamDurability } from "@tanstack/ai";

import { StreamUnavailable } from "../oriStreamLog.adapter";
import { CHAT_GONE } from "./oriMessage";

/** What a capture that was let in owes: nothing when no answer comes, one when the answer is of use. */
interface Owed<Result> {
    readonly giveBack: () => Promise<void>;
    readonly land: (result: Result) => Promise<void>;
}

/** Settles a capture once: the first of the two that goes through. */
export function settledOnce<Result>({ giveBack, land }: Owed<Result>): Owed<Result> {
    let owed = true;
    const settle = async (how: () => Promise<void>) => {
        if (owed) {
            await how();
            owed = false;
        }
    };
    return { giveBack: () => settle(giveBack), land: (result) => settle(() => land(result)) };
}

/**
 * The log's `close` is the one step every reply reaches. When its first write is refused, the chat never starts and
 * none of its middleware runs, so this is what gives that capture back.
 */
export const replyLog = (log: StreamDurability, giveBack: () => Promise<void>): StreamDurability => ({
    ...log,
    append: async (chunks) => {
        try {
            return await log.append(chunks);
        } catch (error) {
            // The library sends the `code` of an error to the phone.
            throw error instanceof StreamUnavailable && error.reason === "refused"
                ? Object.assign(error, { code: CHAT_GONE })
                : error;
        }
    },
    close: async () => {
        try {
            await log.close();
        } finally {
            await giveBack();
        }
    },
});
