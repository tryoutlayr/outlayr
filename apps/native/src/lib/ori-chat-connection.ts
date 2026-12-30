import { CHAT_GONE } from "@outlayr/backend/confect/lib/oriMessage";
import { StreamHttpError, xhrServerSentEvents } from "@tanstack/ai-react";
import type { UIMessage } from "@tanstack/ai-react";
import * as Schema from "effect/Schema";

import type { OriOutcome } from "@/data/ori-outcomes-core";
import { runAnswering, wasStopped } from "@/domain/ori-chat";
import { GOES_BY_ITSELF_MS } from "@/state/ori-unsent";

const RESEND_MS = 500;
const PROBE_MS = 5000;
const BUSY = 423;
const SETTLED = 409;
const GONE = 410;
/** Longer than the server lets any reply run without a sign of life. */
const BUSY_LIMIT_MS = 90_000;

export interface OriChatPorts {
    /** The chat can be reached again, and the message whose fate was lost has to go out once more or be picked up. */
    back: (messageId: string) => void;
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

/** The saved chat could not be read. Expo's fetch gives a lost connection a plain error, with nothing to know it by. */
export class ChatUnreachable extends Schema.TaggedError<ChatUnreachable>()("ChatUnreachable", {
    cause: Schema.Defect(),
}) {
    override get message(): string {
        return "The chat could not be reached";
    }
}

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- anything can be thrown, and this tells what it was.
const statusOf = (error: unknown) => (error instanceof StreamHttpError ? error.status : null);

/** What a request that may have reached the server ends with, when nothing of its reply was heard. */
const isLost = (status: number | null) => status === null || status === 502 || status === 504;

function isAnswered(messages: readonly UIMessage[], messageId: string) {
    const at = messages.findIndex(({ id }) => id === messageId);
    if (at === -1) {
        return false;
    }
    const after = messages.slice(at + 1);
    const next = after.findIndex(({ role }) => role === "user");
    return (next === -1 ? after : after.slice(0, next)).some(({ parts }) =>
        parts.some((part) => part.type === "structured-output" && part.status === "complete")
    );
}

/** The message a run writes the reply to. */
const askedOf = (messages: readonly UIMessage[], runId: string) =>
    messages.find((message) => runAnswering(message) === runId)?.id ?? null;

/** Whether nothing more will come for the message: it has a finished answer, or the person stopped it. */
export const isSettled = (messages: readonly UIMessage[], messageId: string) =>
    isAnswered(messages, messageId) || messages.some((message) => message.id === messageId && wasStopped(message));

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
            try {
                const saved = await sse.hydrate?.(threadId, options);
                if (saved !== undefined) {
                    return saved;
                }
            } catch (error) {
                throw statusOf(error) === null ? new ChatUnreachable({ cause: error }) : error;
            }
            throw new Error("The chat cannot be loaded over this connection");
        });

    /** Messages that left before, and when. Any of them may have arrived without this phone hearing back. */
    const sent = new Map<string, number>();
    /** Sent again by the person, who may have stopped it before. */
    const retried = new Set<string>();
    /** The run each message last went out as, and the ones a later send of the library picked up. */
    const runs = new Map<string, string>();
    const joined = new Map<string, string>();
    const pause = pausable();
    const opening = pausable();
    let waiting: string | null = null;
    const withdrawn = new Set<string>();
    /** The message whose fate is being asked for. */
    let lost: string | null = null;
    /** Ends the request that has not said a word yet, so its message is asked for instead. */
    let unheard: AbortController | null = null;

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

    /** The message of each run seen in the saved chat, for when the run can no longer be followed. */
    const answers = new Map<string, string>();

    const joinRun: NonNullable<typeof sse.joinRun> = async function* joinRun(runId, signal, config) {
        const messageId = answers.get(runId) ?? null;
        try {
            for await (const chunk of sse.joinRun(runId, signal, config)) {
                if (isEndless(chunk) && (await endedWell(messageId, signal))) {
                    return;
                }
                yield chunk;
            }
        } catch (error) {
            if (!signal?.aborted && !(await endedWell(messageId, signal))) {
                throw error;
            }
        }
    };

    type Standing = Awaited<ReturnType<typeof standing>>;

    /** What the server has of a message that left before: its answer, its run, or nothing. */
    async function standing(messageId: string) {
        const { activeRun, messages } = await load();
        const known = messages.some(({ id }) => id === messageId);
        const answering = activeRun && askedOf(messages, activeRun.runId);
        // Any other run is of a message from another phone, whatever the last one here is.
        const own = activeRun !== null && (activeRun.runId === runs.get(messageId) || answering === messageId);
        const settled = retried.has(messageId) ? isAnswered(messages, messageId) : isSettled(messages, messageId);
        return { activeRun, known, messages, own, settled };
    }

    type Connect = Parameters<typeof sse.connect>;

    // One try at sending a message. The chunks go to the library, and how it ended comes back.
    async function* request(
        messageId: string,
        { data, run, said, signal }: { data: Connect[1]; run: Connect[3]; said: Connect[0]; signal: Connect[2] }
    ) {
        if (!sent.has(messageId)) {
            sent.set(messageId, Date.now());
        }
        if (run !== undefined) {
            runs.set(messageId, run.runId);
        }
        retried.delete(messageId);
        ports.asking(messageId);
        let heard = false;
        const report = ports.report();
        const attempt = new AbortController();
        const stop = () => attempt.abort();
        signal?.addEventListener("abort", stop, { once: true });
        unheard = attempt;
        try {
            for await (const chunk of sse.connect(said, { ...data, ...report }, attempt.signal, run)) {
                if (chunk.type === "RUN_ERROR" && chunk.code === CHAT_GONE) {
                    hold(null);
                    ports.gone();
                } else if (!heard) {
                    heard = true;
                    unheard = null;
                    hold(null);
                    ports.taken(messageId);
                    ports.recorded(report.outcomes);
                }
                if (heard && isEndless(chunk) && (await endedWell(messageId, signal))) {
                    break;
                }
                yield chunk;
            }
            return { failure: null, heard };
        } catch (error) {
            return {
                failure: error instanceof Error ? error : new Error("The chat could not be reached", { cause: error }),
                heard,
            };
        } finally {
            signal?.removeEventListener("abort", stop);
            unheard = null;
        }
    }

    // Hands over a reply the server already has, or is still writing. False when the message has to go out.
    async function* pickUp(messageId: string, found: Standing, signal: Connect[2], run: Connect[3]) {
        if (found.settled) {
            ports.taken(messageId);
            ports.saved(found.messages);
            hold(null);
            return true;
        }
        if (found.activeRun === null || !found.own) {
            return false;
        }
        hold(null);
        ports.taken(messageId);
        if (run !== undefined) {
            joined.set(run.runId, found.activeRun.runId);
        }
        answers.set(found.activeRun.runId, messageId);
        yield* joinRun(found.activeRun.runId, signal);
        return true;
    }

    const connect: typeof sse.connect = async function* connect(messages, data, signal, run) {
        // The server keeps the chat and reads only what is new. The rest would send every photo again each time.
        const said = messages.slice(-1);
        const [asked] = said;
        const messageId = (asked !== undefined && "id" in asked ? asked.id : undefined) ?? "";
        const giveUpAt = Date.now() + BUSY_LIMIT_MS;
        let renewed = false;
        let losses = 0;
        // Ending without a word is how a message is taken back: the library reads it as a turn that went well.
        while (!withdrawn.has(messageId)) {
            if (sent.has(messageId)) {
                // oxlint-disable-next-line no-await-in-loop -- sent again only once it is known to be unanswered.
                const found = await standing(messageId);
                if (yield* pickUp(messageId, found, signal, run)) {
                    return;
                }
                if (found.activeRun === null && !found.known) {
                    // What it waited for was written on another phone.
                    ports.saved(found.messages);
                }
                if (found.activeRun !== null && Date.now() < giveUpAt) {
                    hold(messageId);
                    // oxlint-disable-next-line no-await-in-loop -- one reply at a time.
                    await pause.wait(RESEND_MS, signal);
                    if (signal?.aborted) {
                        return;
                    }
                    continue;
                }
                if (losses > 0 && found.known) {
                    throw new Error("The reply ended without an answer");
                }
                if (withdrawn.has(messageId)) {
                    break;
                }
            }
            const { failure, heard } = yield* request(messageId, { data, run, said, signal });
            if (signal?.aborted || (failure === null && heard)) {
                return;
            }
            const status = statusOf(failure);
            if (status === 401 && !renewed) {
                renewed = true;
                refused = true;
            } else if (status === BUSY && Date.now() < giveUpAt) {
                hold(messageId);
                // oxlint-disable-next-line no-await-in-loop -- one reply at a time.
                await pause.wait(RESEND_MS, signal);
                if (signal?.aborted) {
                    return;
                }
            } else if (!heard && losses < 2 && (status === SETTLED || isLost(status))) {
                // The server may have it all the same, which the next round asks before anything goes out again.
                losses += 1;
                // oxlint-disable-next-line no-await-in-loop -- one reply at a time.
                await pause.wait(status === SETTLED ? 0 : RESEND_MS, signal);
            } else {
                hold(null);
                if (status === GONE) {
                    ports.gone();
                }
                // oxlint-disable-next-line no-await-in-loop -- the last thing this message does.
                if (heard && (await endedWell(messageId, signal))) {
                    return;
                }
                throw failure ?? new Error("The server said nothing");
            }
        }
        hold(null);
    };

    /**
     * After the connection was lost for good, asks until the chat can be read again, and then tells what became of the
     * message. One the server never saw goes out by itself only while the person still expects it.
     */
    const trace = async (messageId: string) => {
        const askedAt = sent.get(messageId);
        if (askedAt === undefined) {
            return;
        }
        lost = messageId;
        while (lost === messageId) {
            // oxlint-disable-next-line no-await-in-loop -- the wait is what paces the asking.
            await opening.wait(PROBE_MS);
            // oxlint-disable-next-line no-await-in-loop -- asked again only after it failed.
            const found = lost === messageId ? await standing(messageId).catch(() => null) : null;
            if (found === null || lost !== messageId) {
                continue;
            }
            lost = null;
            if (found.settled) {
                ports.taken(messageId);
                ports.saved(found.messages);
            } else if (found.own || (!found.known && Date.now() - askedAt < GOES_BY_ITSELF_MS)) {
                ports.back(messageId);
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
                const asked = saved.activeRun && askedOf(saved.messages, saved.activeRun.runId);
                if (saved.activeRun !== null && asked !== null) {
                    answers.set(saved.activeRun.runId, asked);
                }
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
            body: JSON.stringify({ ...run, runId: joined.get(run.runId) ?? run.runId }),
            headers: { ...(await authorized()), "Content-Type": "application/json" },
            method: "POST",
        });
    };

    return {
        connection: { ...sse, cancelRun, connect, hydrate, joinRun },
        refresh,
        reload: () => {
            opening.end();
            unheard?.abort();
        },
        /** The person sends a message again, or leaves the chat: its fate does not have to be asked for. */
        settle: (messageId: string | null) => {
            lost = null;
            if (messageId !== null && sent.has(messageId)) {
                sent.set(messageId, Date.now());
                retried.add(messageId);
            }
        },
        trace,
        /** Takes back a message the server has not taken yet. */
        withdraw: (messageId: string) => {
            withdrawn.add(messageId);
            pause.end();
        },
    };
}

export type OriChatConnection = ReturnType<typeof oriChatConnection>;
