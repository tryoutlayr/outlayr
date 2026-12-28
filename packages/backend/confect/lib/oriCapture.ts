import type { StreamDurability } from "@tanstack/ai";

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
export const givesBackAtEnd = (log: StreamDurability, giveBack: () => Promise<void>): StreamDurability => ({
    ...log,
    close: async () => {
        try {
            await log.close();
        } finally {
            await giveBack();
        }
    },
});
