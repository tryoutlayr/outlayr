import type { ScanPhoto } from "@/hooks/use-receipt-scan";

import type { OriChat } from "./ori-outcomes";

/** One thing said to Ori. Its id names the message and the capture it counts as, however often it is sent. */
export interface OriSaid {
    readonly id: string;
    readonly photo: { readonly image: ArrayBuffer; readonly shown: ScanPhoto } | null;
    /** The payment of the live transcript these words came from, good for one send. */
    readonly take: { readonly takeId: string; readonly takeThreadId: string } | null;
    /** Empty for a photo. */
    readonly text: string;
}

interface Left {
    readonly chat: OriChat;
    /** Null when a message had failed, so the rest waited for the person. */
    readonly at: number | null;
    readonly said: readonly OriSaid[];
}

/** Later than this, words about money would go out as a surprise. */
export const GOES_BY_ITSELF_MS = 2 * 60_000;

// What a chat had not sent when it was left. In memory only: photos would weigh too much on disk.
const left = new Map<string, Left>();

// Chats deleted here while open. Their screen still hands in what it holds when it moves on to the next one.
const erased = new Set<string>();

/** Goes up when everyone's words are dropped, so a screen opened before that keeps none either. */
let era = 0;

export const unsentEra = () => era;

const keyOf = ({ threadId, userId }: OriChat) => `${userId}:${threadId}`;

export function leaveUnsent(chat: OriChat, said: readonly OriSaid[], { at, since }: { at: Left["at"]; since: number }) {
    if (said.length > 0 && since === era && !erased.has(keyOf(chat))) {
        left.delete(keyOf(chat));
        left.set(keyOf(chat), { at, chat, said });
    }
}

/** For a recording or a photo that got ready after its chat was left. */
export function addUnsent(chat: OriChat, said: OriSaid, at: number) {
    const before = left.get(keyOf(chat));
    leaveUnsent(chat, [...(before?.said ?? []), said], { at: before === undefined ? at : before.at, since: era });
}

/** The chat they left last with words in it. The server may not know it yet, so it is not in any list. */
export const leftChat = (userId: string) => [...left.values()].findLast(({ chat }) => chat.userId === userId)?.chat;

/** Taken once. `goes` when it was left so recently that it may be sent without asking. */
export function takeUnsent(chat: OriChat, now: number) {
    const key = keyOf(chat);
    const found = left.get(key);
    left.delete(key);
    return found === undefined
        ? { goes: false, said: [] }
        : { goes: found.at !== null && now - found.at < GOES_BY_ITSELF_MS, said: found.said };
}

/** Drops the words that wait in a chat the person deleted, and those its screen would still leave. */
export function forgetUnsentIn(chat: OriChat) {
    left.delete(keyOf(chat));
    erased.add(keyOf(chat));
}

/** Nobody is signed in any more, and the next person must not find words or photos of the last one. */
export function forgetAllUnsent() {
    left.clear();
    erased.clear();
    era += 1;
}

/** Drops the words that wait in every chat of a person, and those the open one would still leave. */
export function forgetUnsent(userId: string, openThreadId: string | null) {
    for (const [key, { chat }] of left) {
        if (chat.userId === userId) {
            left.delete(key);
        }
    }
    if (openThreadId !== null) {
        forgetUnsentIn({ threadId: openThreadId, userId });
    }
}
