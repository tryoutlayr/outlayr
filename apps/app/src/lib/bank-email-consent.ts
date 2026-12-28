import { api } from "@outlayr/backend/convex/_generated/api";

import { convexClient } from "@/lib/convex";

// A lost connection queues the mutation instead of failing it, so silence counts as a failure.
const ANSWER_MS = 10_000;

/** Takes the permission back on the server, which reads bank emails with its own copy of it. */
export function withdrawBankEmails(landedLate: () => void) {
    const { promise, reject, resolve } = Promise.withResolvers<null>();
    let gaveUp = false;
    const timer = setTimeout(() => {
        gaveUp = true;
        reject(new Error("Bank emails got no answer"));
    }, ANSWER_MS);
    const landed = async () => {
        try {
            await convexClient().mutation(api.bankEmail.withdrawConsent, {});
            if (gaveUp) {
                landedLate();
            }
            resolve(null);
        } catch (error) {
            reject(error);
        } finally {
            clearTimeout(timer);
        }
    };
    void landed();
    return promise;
}
