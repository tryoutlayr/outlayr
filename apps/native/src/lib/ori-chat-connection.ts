import { CHAT_GONE } from "@outlayr/backend/confect/lib/oriMessage";
import { StreamHttpError, xhrServerSentEvents } from "@tanstack/ai-react";
import type { UIMessage } from "@tanstack/ai-react";

import type { OriOutcome } from "@/data/ori-outcomes-core";
import { wasStopped } from "@/domain/ori-chat";

const RESEND_MS = 500;
/** Longer than the server lets any reply run without a sign of life. */
const BUSY_LIMIT_MS = 90_000;

export interface OriChatPorts {
    asking: (messageId: string) => void;
    /** The message that waits for a reply this chat still has running, or null once the server took it. */
    held: (messageId: string | null) => void;
    /** The server does not take messages for a chat that was deleted. */
    gone: () => void;
    /** Made here and never sent, so the server has nothing to load. */
    isNew: () => boolean;
    offline: (offline: boolean) => void;
    /** The server recorded what the request reported. */
    recorded: (outcomes: readonly OriOutcome[]) => void;
    /** Read when the request leaves, not when the message was written. */
    report: () => { readonly outcomes: readonly OriOutcome[]; readonly today: string };
    /** The chat as the server keeps it, when a reply was finished without this connection seeing its end. */
    saved: (messages: UIMessage[]) => void;
    /** The message is in the chat the server keeps. */
    taken: (messageId: string) => void;
    /** Null when nobody is signed in. `fresh` after the server refused the last one. */
    token: (fresh: boolean) => Promise<string | null>;
    url: string;
}

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- anything can be thrown, and this tells what it was.
const statusOf = (error: unknown) => (error instanceof StreamHttpError ? error.status : null);

/** Whether nothing more will come for the message: it has a finished answer, or the person stopped it. */
function isSettled(messages: readonly UIMessage[], messageId: string) {
    const at = messages.findIndex(({ id }) => id === messageId);
    const asked = messages[at];
    if (asked === undefined) {
        return false;
    }
    if (wasStopped(asked)) {
        return true;
    }
    const after = messages.slice(at + 1);
    const next = after.findIndex(({ role }) => role === "user");
    return (next === -1 ? after : after.slice(0, next)).some(({ parts }) =>
        parts.some((part) => part.type === "structured-output" && part.status === "complete")
    );
}

/**
 * A failure the server reports may only be that of the stream: its log can expire, or move from a guest to the account
 * they made, while the reply goes on. The saved chat knows.
 */
const isEndless = ({ type }: { type: string }) => type === "RUN_ERROR";

/** A wait that anyone can cut short. */
function pausable() {
    const wakes = new Set<() => void>();
    return {
        end: () => {
            for (const wake of wakes) {
                wake();
            }
        },
        wait: (ms: number | null, signal?: AbortSignal) =>
            new Promise<void>((resolve) => {
                const wake = () => {
                    wakes.delete(wake);
                    clearTimeout(timer);
                    signal?.removeEventListener("abort", wake);
                    resolve();
                };
                const timer = ms === null ? undefined : setTimeout(wake, ms);
                wakes.add(wake);
                signal?.addEventListener("abort", wake, { once: true });
                if (signal?.aborted) {
                    wake();
                }
            }),
    };
}

/**
 * One chat's line to the server. The library picks up a dropped reply where it stopped. What it cannot do is done here:
 * wait for a chat that is busy, never send twice what the server already answered, and read the saved chat once there
 * is nothing left to pick up.
 */
export function oriChatConnection(threadId: string, ports: OriChatPorts) {
    let refused = false;
    const authorized = async (): Promise<Record<string, string>> => {
        const token = await ports.token(refused);
        refused = false;
        return token === null ? {} : { Authorization: `Bearer ${token}` };
    };
    const sse = xhrServerSentEvents(ports.url, async () => ({ headers: await authorized() }));

    /** Runs again with a new token when the server turned the first one down. */
    const signedIn = async <Result>(call: () => Promise<Result>) => {
        try {
            return await call();
        } catch (error) {
            if (statusOf(error) !== 401) {
                throw error;
            }
            refused = true;
            return await call();
        }
    };
    const load = (options?: Parameters<NonNullable<typeof sse.hydrate>>[1]) =>
        signedIn(async () => {
            const saved = await sse.hydrate?.(threadId, options);
            if (saved === undefined) {
                throw new Error("The chat cannot be loaded over this connection");
            }
            return saved;
        });

    /** Messages that left before. Any of them may have arrived without this phone hearing back. */
    const sent = new Set<string>();
    const pause = pausable();
    const opening = pausable();
    let waiting: string | null = null;
    const withdrawn = new Set<string>();

    const hold = (messageId: string | null) => {
        if (waiting !== messageId) {
            waiting = messageId;
            ports.held(messageId);
        }
    };

    /** The chat once no reply runs in it, or null when that takes too long. */
    async function chatAtRest(signal?: AbortSignal) {
        const giveUpAt = Date.now() + BUSY_LIMIT_MS;
        for (;;) {
            if (signal?.aborted || Date.now() > giveUpAt) {
                return null;
            }
            // oxlint-disable-next-line no-await-in-loop -- each look waits for the one before it.
            const { activeRun, messages } = await load();
            if (activeRun === null) {
                return messages;
            }
            // oxlint-disable-next-line no-await-in-loop -- the wait is what paces the looking.
            await pause.wait(RESEND_MS, signal);
        }
    }

    /** The end of a reply whose stream was lost for good. False when the server has none either. */
    async function endedWell(messageId: string | null, signal?: AbortSignal) {
        const messages = await chatAtRest(signal).catch(() => null);
        const asked = messageId ?? messages?.findLast(({ role }) => role === "user")?.id;
        if (messages === null || asked === undefined || !isSettled(messages, asked)) {
            return false;
        }
        ports.saved(messages);
        return true;
    }

    /** Reads what another phone wrote, once its reply ends, however it did. */
    const refresh = async () => {
        const messages = await chatAtRest().catch(() => null);
        if (messages !== null) {
            ports.saved(messages);
        }
    };

    const connect: typeof sse.connect = async function* connect(messages, data, signal, run) {
        // The server keeps the chat and reads only what is new. The rest would send every photo again each time.
        const said = messages.slice(-1);
        const [asked] = said;
        const messageId = (asked !== undefined && "id" in asked ? asked.id : undefined) ?? "";
        const giveUpAt = Date.now() + BUSY_LIMIT_MS;
        let renewed = false;
        // Ending without a word is how a message is taken back: the library reads it as a turn that went well.
        while (!withdrawn.has(messageId)) {
            if (sent.has(messageId)) {
                // oxlint-disable-next-line no-await-in-loop -- sent again only once it is known to be unanswered.
                const saved = await load();
                if (isSettled(saved.messages, messageId)) {
                    ports.taken(messageId);
                    ports.saved(saved.messages);
                    hold(null);
                    return;
                }
                if (saved.activeRun === null && !saved.messages.some(({ id }) => id === messageId)) {
                    // What it waited for was written on another phone.
                    ports.saved(saved.messages);
                }
                if (saved.activeRun !== null && Date.now() < giveUpAt) {
                    hold(messageId);
                    // oxlint-disable-next-line no-await-in-loop -- one reply at a time.
                    await pause.wait(RESEND_MS, signal);
                    if (signal?.aborted) {
                        return;
                    }
                    continue;
                }
                if (withdrawn.has(messageId)) {
                    break;
                }
            }
            sent.add(messageId);
            ports.asking(messageId);
            let heard = false;
            const report = ports.report();
            try {
                // oxlint-disable-next-line no-await-in-loop -- one reply at a time.
                for await (const chunk of sse.connect(said, { ...data, ...report }, signal, run)) {
                    if (chunk.type === "RUN_ERROR" && chunk.code === CHAT_GONE) {
                        hold(null);
                        ports.gone();
                    } else if (!heard) {
                        heard = true;
                        hold(null);
                        ports.taken(messageId);
                        ports.recorded(report.outcomes);
                    }
                    if (heard && isEndless(chunk) && (await endedWell(messageId, signal))) {
                        return;
                    }
                    yield chunk;
                }
                return;
            } catch (error) {
                if (signal?.aborted) {
                    return;
                }
                const status = statusOf(error);
                if (status === 401 && !renewed) {
                    renewed = true;
                    refused = true;
                } else if (status !== 409 || Date.now() > giveUpAt) {
                    hold(null);
                    // oxlint-disable-next-line no-await-in-loop -- the last thing this message does.
                    if (heard && (await endedWell(messageId, signal))) {
                        return;
                    }
                    throw error;
                } else {
                    hold(messageId);
                    // oxlint-disable-next-line no-await-in-loop -- one reply at a time.
                    await pause.wait(RESEND_MS, signal);
                    if (signal?.aborted) {
                        return;
                    }
                }
            }
        }
        hold(null);
    };

    const joinRun: NonNullable<typeof sse.joinRun> = async function* joinRun(runId, signal, config) {
        try {
            for await (const chunk of sse.joinRun(runId, signal, config)) {
                if (isEndless(chunk) && (await endedWell(null, signal))) {
                    return;
                }
                yield chunk;
            }
        } catch (error) {
            if (!signal?.aborted && !(await endedWell(null, signal))) {
                throw error;
            }
        }
    };

    /** Never fails: a chat that cannot be read stays loading, and `reload` tries again. */
    const hydrate = async (_: string, options?: Parameters<typeof load>[0]): ReturnType<typeof load> => {
        if (ports.isNew()) {
            return { activeRun: null, interrupts: null, messages: [] };
        }
        for (;;) {
            try {
                // oxlint-disable-next-line no-await-in-loop -- tried again only after it failed.
                const saved = await load(options);
                ports.offline(false);
                return saved;
            } catch {
                ports.offline(true);
                // oxlint-disable-next-line no-await-in-loop -- until the person or the network asks for it.
                await opening.wait(null);
            }
        }
    };

    const cancelRun = async (run: { runId: string; threadId: string }) => {
        await fetch(`${ports.url}/stop`, {
            body: JSON.stringify(run),
            headers: { ...(await authorized()), "Content-Type": "application/json" },
            method: "POST",
        });
    };

    return {
        connection: { ...sse, cancelRun, connect, hydrate, joinRun },
        refresh,
        reload: () => opening.end(),
        /** Takes back a message the server has not taken yet. */
        withdraw: (messageId: string) => {
            withdrawn.add(messageId);
            pause.end();
        },
    };
}

export type OriChatConnection = ReturnType<typeof oriChatConnection>;
