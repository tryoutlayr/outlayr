import type { UIMessage } from "@tanstack/ai-react";

import type { OriPastChange } from "@/components/ori/ori-chat-props";
import { useOriSavedRows } from "@/data/ori-saved-rows";
import type { Database } from "@/db/client";
import { proposalOf, readChat, storedOutcomes } from "@/domain/ori-chat";
import type { ChatReply, ChatTurn, TurnChange, WholeReply } from "@/domain/ori-chat";
import { saidIn } from "@/state/ori-line";
import type { LineFacts } from "@/state/ori-line";
import { useOriOutcomes } from "@/state/ori-outcomes";
import type { OriChat, ReadOutcomes } from "@/state/ori-outcomes";

import { useResolvedPhase } from "./use-resolved-phase";

/** A whole reply with its changes as rows. The screen words the ones that are not changes. */
type Shown<Reply> = Reply extends { changes: readonly TurnChange[] }
    ? Omit<Reply, "changes"> & { changes: readonly OriPastChange[] }
    : Reply;

export type OriChatReply = Shown<WholeReply> | Exclude<ChatReply, WholeReply>;

export interface OriChatTurn {
    at: Date;
    id: string;
    photo: { height: number; uri: string; width: number } | null;
    /** It was a photo, and this phone no longer has the picture. */
    photoGone: boolean;
    reply: OriChatReply;
    text: string;
}

/** The turns of the open chat with what became of each change, and the changes that still wait. */
export function useOriTurns(
    db: Database,
    {
        chat,
        currency,
        facts,
        messages,
        mine,
        openedAt,
        server,
        working,
    }: {
        chat: OriChat;
        currency: string;
        facts: LineFacts;
        messages: readonly UIMessage[];
        /** Made here and not read back yet, so nobody else can have settled a change of it. */
        mine: boolean;
        /** For a message neither the phone nor the server knows the time of. */
        openedAt: Date;
        server: ReadOutcomes | null | undefined;
        working: boolean;
    }
) {
    const { complete, outcomes: told } = useOriOutcomes(db, chat, server);
    /** Until then, a change that looks as if it waits may have been saved. */
    const known = complete || (mine && server === undefined);
    const outcomes = new Map([
        ...storedOutcomes(messages),
        ...told.map(({ changeId, outcome }) => [changeId, outcome] as const),
    ]);
    const { turns, waiting } = readChat(messages, {
        failures: facts.failures,
        // One that waits for another reply is in the queue, not a turn yet.
        hidden: facts.waiting === null ? facts.hidden : new Set(facts.hidden).add(facts.waiting),
        outcomes,
        stopped: facts.stopped,
        working,
    });
    const rowsOf = new Map(told.map(({ changeId, rowIds }) => [changeId, rowIds ?? []]));
    const savedRows = useOriSavedRows(db, [...rowsOf.values()].flat());

    const pastsOf = ({ fate, id, step }: TurnChange): OriPastChange[] => {
        const proposed = proposalOf(step, currency);
        const rows = rowsOf.get(id)?.flatMap((rowId) => savedRows.get(rowId) ?? []) ?? [];
        if (rows.length === 0) {
            return [{ ...proposed, fate, key: id }];
        }
        // Two phones with no signal can each have paid another of the loans it could be.
        return rows.slice(0, step.do === "payment" ? rows.length : 1).map(({ deleted, money, name }, index) => ({
            fate: fate === "saved" && deleted ? "deleted" : fate,
            key: index === 0 ? id : `${id}:${index}`,
            money: money === null ? proposed.money : { ...money, currency: money.currency ?? currency },
            name: name || proposed.name,
        }));
    };
    const wholeOf = (reply: WholeReply): Shown<WholeReply> =>
        reply.kind === "changed" ? { ...reply, changes: reply.changes.flatMap(pastsOf) } : reply;
    /** The server names no change for a photo of installments, so what its form saved is told under the message. */
    const plansOf = (id: string): Shown<WholeReply> | null => {
        const fate = outcomes.get(id);
        if (fate !== "saved" && fate !== "undone") {
            return null;
        }
        const rows = rowsOf.get(id)?.flatMap((rowId) => {
            const row = savedRows.get(rowId);
            return row === undefined ? [] : [{ key: rowId, ...row }];
        });
        const changes = rows?.map(({ deleted, key, money, name }): OriPastChange => ({
            fate: fate === "saved" && deleted ? "deleted" : fate,
            key,
            money: money && { ...money, currency: money.currency ?? currency },
            name,
        }));
        return {
            changes: changes?.length ? changes : [{ fate, key: id, money: null, name: "" }],
            kind: "changed",
            touched: [],
        };
    };
    const replyOf = (reply: ChatReply): OriChatReply => {
        switch (reply.kind) {
            case "answered":
            case "changed":
            case "missed": {
                return wholeOf(reply);
            }
            default: {
                return reply;
            }
        }
    };
    const turnOf = ({ at, id, photo, reply, text }: ChatTurn): OriChatTurn => {
        const shown = saidIn(facts, id)?.photo?.shown ?? null;
        return {
            at: at ?? openedAt,
            id,
            photo: shown,
            photoGone: photo && shown === null,
            reply: (reply.kind === "missed" && reply.handoff !== null ? plansOf(id) : null) ?? replyOf(reply),
            text,
        };
    };

    const read = turns.map(turnOf);
    // The last turn changes with every piece of its reply. The ones before it stay the same objects, and so their rows.
    const past = read.slice(0, -1);
    const settled = useResolvedPhase(JSON.stringify(past), () => past);
    return { known, turns: [...settled, ...read.slice(-1)], waiting: known ? waiting : [] };
}
