import type { DebugConfig } from "@tanstack/ai";
import * as Predicate from "effect/Predicate";

const ignore = () => undefined;

/**
 * By default the library prints the whole error of a failed call. For models without native structured output
 * its message quotes the answer: a shop, an amount, a person's name.
 */
export const quietErrors = {
    logger: {
        debug: ignore,
        error: (message, meta) => {
            const error = meta?.error;
            console.error(message, {
                // All that OpenAI's adapter passes besides the message.
                code: Predicate.hasProperty(error, "code") ? error.code : undefined,
                name: Predicate.hasProperty(error, "name") ? error.name : undefined,
                status: Predicate.hasProperty(error, "status") ? error.status : undefined,
            });
        },
        info: ignore,
        // The text is the library's own: a truncated answer, a dropped option.
        warn: (message) => {
            console.warn(message);
        },
    },
} satisfies DebugConfig;
