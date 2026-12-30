import { cloudRuntime } from "./cloud-runtime";

const TIMEOUT_MS = 20_000;

let kept: { token: string; userId: string } | null = null;

/** The person's token, asked for once: every message of a chat needs it, and fetching it would delay each one. */
export async function oriChatToken(userId: string | null, fresh: boolean) {
    if (userId === null) {
        return null;
    }
    if (kept?.userId === userId && !fresh) {
        return kept.token;
    }
    kept = null;
    const reply = await cloudRuntime?.authClient.convex.token({
        // The token fetch retries until aborted.
        fetchOptions: { signal: AbortSignal.timeout(TIMEOUT_MS), throw: false },
    });
    const token = reply?.data?.token ?? null;
    kept = token === null ? null : { token, userId };
    return token;
}
