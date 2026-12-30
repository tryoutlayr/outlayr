import { StreamHttpError } from "@tanstack/ai-react";
import type { UIMessage } from "@tanstack/ai-react";

import { newId } from "@/domain/ids";
import type { VoiceFailure } from "@/domain/voice-entry";
import { ChatUnreachable, isSettled, oriChatConnection } from "@/lib/ori-chat-connection";
import type { OriChatPorts } from "@/lib/ori-chat-connection";

import { leaveUnsent, takeUnsent, unsentEra } from "./ori-unsent";
import type { OriSaid } from "./ori-unsent";

/** What this phone knows of an open chat that its messages do not say. */
export interface LineFacts {
    /** Its connection was lost, and it goes out again to be answered or picked up where it is. */
    readonly back: string | null;
    readonly failures: ReadonlyMap<string, VoiceFailure>;
    /** The server said the chat was deleted. */
    readonly gone: boolean;
    /** Taken back before the server took them. */
    readonly hidden: ReadonlySet<string>;
    /** Who the server has had this chat for. Not finding it for them any more means it was deleted. */
    readonly kept: string | null;
    /** The chat could not be loaded. */
    readonly offline: boolean;
    /** What keeps the words not sent yet: the chat until it can take them, or the person after a failure. */
    readonly on: "chat" | "person" | null;
    /** Everything said here, oldest first. */
    readonly said: readonly OriSaid[];
    /** The chat as the server keeps it, until it is shown. */
    readonly saved: readonly UIMessage[] | null;
    readonly stopped: ReadonlySet<string>;
    /** Said with nothing before it, so it goes to the chat without ever showing as waiting. */
    readonly straight: string | null;
    /** The server has them. */
    readonly taken: ReadonlySet<string>;
    /** Waits for a reply the server is still writing in this chat. */
    readonly waiting: string | null;
}

const STATUS_FAILURE = new Map<number, VoiceFailure>([
    [401, "unauthenticated"],
    [402, "notEntitled"],
    [429, "rateLimited"],
    [503, "notConfigured"],
]);

/** The errors the library gives a connection that broke. An answer the server says failed has no name of its own. */
const LOST = new Set([
    "AbortError",
    "DurableStreamIncompleteError",
    "StreamReadError",
    "StreamReconnectLimitError",
    "StreamTruncatedError",
    "TimeoutError",
    "TypeError",
]);

export function failureOf(error: Error): VoiceFailure {
    if (error instanceof StreamHttpError) {
        return STATUS_FAILURE.get(error.status) ?? "provider";
    }
    return error instanceof ChatUnreachable || LOST.has(error.name) ? "offline" : "provider";
}

const without = <Key, Value>(map: ReadonlyMap<Key, Value>, key: Key) =>
    new Map([...map].filter(([candidate]) => candidate !== key));

/** Said, and neither taken by the server nor given up on. */
const openIn = ({ failures, hidden, said, stopped, taken }: LineFacts) =>
    said.filter(({ id }) => !(taken.has(id) || hidden.has(id) || failures.has(id) || stopped.has(id)));

/** What still waits for its turn. `messages` are the ones the library holds. */
export function queueIn(facts: LineFacts, messages: readonly UIMessage[]): OriSaid[] {
    const shown = new Set(messages.map(({ id }) => id));
    return openIn(facts).filter(({ id }) => !shown.has(id) || id === facts.waiting);
}

/** Words the server never took, failed ones included. */
const untakenIn = ({ hidden, said, stopped, taken }: LineFacts) =>
    said.filter(({ id }) => !(taken.has(id) || hidden.has(id) || stopped.has(id)));

export const saidIn = ({ said }: LineFacts, messageId: string) => said.find(({ id }) => id === messageId);

/**
 * What goes out when the person asks for a message again. The last one keeps its id, whoever wrote it: another phone
 * may have sent it again since, and with a new id the server would answer it twice.
 */
export function saidAgain(facts: LineFacts, { id, text }: { id: string; text: string }, last: string | undefined) {
    const had = saidIn(facts, id);
    const words: OriSaid = { id: newId(), photo: had?.photo ?? null, take: null, text };
    return id === last ? (had ?? { ...words, id }) : words;
}

/** Whether the message is on its way: a failed one that goes out again is in the chat before the library sends it. */
export const isGoing = (facts: LineFacts, messageId: string) =>
    facts.waiting !== messageId && openIn(facts).some(({ id }) => id === messageId);

type LinePorts = Pick<OriChatPorts, "isNew" | "recorded" | "report" | "token" | "url">;

/**
 * One chat's line: the connection its library client uses, and what became of each message sent over it. It outlives
 * the screen's renders and never moves to another chat.
 */
export function createOriLine(threadId: string, ports: LinePorts) {
    let facts: LineFacts = {
        back: null,
        failures: new Map(),
        gone: false,
        hidden: new Set(),
        kept: null,
        offline: false,
        on: "chat",
        said: [],
        saved: null,
        stopped: new Set(),
        straight: null,
        taken: new Set(),
        waiting: null,
    };
    const since = unsentEra();
    let asking: string | null = null;
    let opened = false;
    /** In the library's hands. It drops all of them when a reply fails or is stopped. */
    let given = new Set<string>();
    /** A stop takes the server a moment, and it refuses the next message until then. */
    let ending = false;
    const listeners = new Set<() => void>();
    const write = (next: Partial<LineFacts>) => {
        facts = { ...facts, ...next };
        for (const listener of listeners) {
            listener();
        }
    };

    /** The chat was deleted, and what waited to be said in it goes with it. */
    const vanish = () => {
        if (!facts.gone) {
            settle(null);
            const said = facts.said.filter(({ id }) => facts.taken.has(id));
            write({ failures: new Map(), gone: true, on: "chat", said, waiting: null });
        }
    };

    const { connection, refresh, reload, settle, trace, withdraw } = oriChatConnection(threadId, {
        ...ports,
        asking: (messageId) => {
            asking = messageId;
        },
        back: (back) => write({ back }),
        gone: () => vanish(),
        held: (waiting) => write({ waiting }),
        offline: (offline) => {
            if (facts.offline !== offline) {
                write({ offline });
            }
        },
        saved: (saved) => {
            const failures = new Map([...facts.failures].filter(([id]) => !isSettled(saved, id)));
            // The failure that held the rest back was only of the connection.
            const goesOn = facts.failures.size > 0 && failures.size === 0;
            write({ back: null, failures, on: goesOn ? "chat" : facts.on, saved });
        },
        taken: (messageId) => write({ taken: new Set(facts.taken).add(messageId), waiting: null }),
    });

    return {
        connection,
        /** The library drops its queue on a failure, so what waited stays here until the person sends again. */
        fail: (error: Error, lastAsked: string | undefined) => {
            const messageId = asking ?? lastAsked;
            if (messageId !== undefined && !facts.stopped.has(messageId)) {
                given = new Set();
                const failure = failureOf(error);
                write({
                    failures: new Map(facts.failures).set(messageId, failure),
                    on: "person",
                    waiting: null,
                });
                if (failure === "offline") {
                    void trace(messageId);
                }
            }
        },
        get: () => facts,
        keep: (kept: string) => {
            if (facts.kept !== kept) {
                write({ kept });
            }
        },
        /**
         * What the library can have now: all of it while it takes messages, and nothing while the chat or the person
         * holds it back.
         */
        letGo: (idle: boolean) => {
            if (facts.on === "person" || (facts.on === "chat" && !idle)) {
                return [];
            }
            const going = openIn(facts).filter(({ id }) => !given.has(id));
            given = new Set([...given, ...going.map(({ id }) => id)]);
            const [first] = going;
            const waiting = ending && first !== undefined ? first.id : facts.waiting;
            ending &&= first === undefined;
            if (facts.on !== null || waiting !== facts.waiting) {
                write({ on: null, waiting });
            }
            return going;
        },
        /** What the server already had is a turn of the chat, not something still to send. */
        loaded: (messages: readonly UIMessage[]) => {
            if (!opened) {
                opened = true;
                write({ taken: new Set([...facts.taken, ...messages.map(({ id }) => id)]) });
            }
        },
        /** Takes back what was left here the last time. */
        open: (userId: string, now: number) => {
            const { goes, said } = takeUnsent({ threadId, userId }, now);
            const known = new Set(facts.said.map(({ id }) => id));
            const back = said.filter(({ id }) => !known.has(id));
            if (back.length > 0) {
                write({ on: goes ? facts.on : "person", said: [...facts.said, ...back] });
            }
        },
        refresh,
        reload,
        remove: (messageId: string) => {
            withdraw(messageId);
            write({
                hidden: new Set(facts.hidden).add(messageId),
                waiting: facts.waiting === messageId ? null : facts.waiting,
            });
        },
        say: (said: OriSaid, free: boolean) =>
            write({
                on: facts.on === "person" ? "chat" : facts.on,
                said: [...facts.said, said],
                straight: free && openIn(facts).length === 0 ? said.id : facts.straight,
            }),
        shown: () => write({ saved: null }),
        /** Only the reply that runs. What waits behind it goes on once the chat can take it. */
        stop: (messageId: string) => {
            given = new Set();
            ending = true;
            write({ on: "chat", stopped: new Set(facts.stopped).add(messageId) });
        },
        subscribe: (listener: () => void) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        threadId,
        /** The same message once more. One written on another phone goes ahead of what waits here. */
        tryAgain: (again: OriSaid) => {
            const messageId = again.id;
            // One that comes back by itself was not asked for again, so a stop on another phone still counts.
            settle(facts.back === messageId ? null : messageId);
            given.delete(messageId);
            write({
                back: null,
                failures: without(facts.failures, messageId),
                on: "chat",
                said: saidIn(facts, messageId) === undefined ? [again, ...facts.said] : facts.said,
                stopped: new Set([...facts.stopped].filter((id) => id !== messageId)),
                taken: new Set([...facts.taken].filter((id) => id !== messageId)),
            });
        },
        vanish,
        /** Keeps what the server never took for when this chat opens again. */
        leave: (userId: string, at: number) => {
            settle(null);
            const { failures, gone, hidden, kept, on, said, stopped } = facts;
            if (gone) {
                return;
            }
            const waits = on === "person" || failures.size > 0;
            // Until the server lists the chat, what it took is kept too: it is the only way back to it.
            const unlisted = kept === null;
            const rest = unlisted ? said.filter(({ id }) => !(hidden.has(id) || stopped.has(id))) : untakenIn(facts);
            leaveUnsent({ threadId, userId }, rest, { at: waits ? null : at, since });
        },
    };
}

export type OriLine = ReturnType<typeof createOriLine>;
