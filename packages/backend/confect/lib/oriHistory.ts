import type { ModelMessage } from "@tanstack/ai";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";

import { CONTEXT_TURNS } from "../voiceEntry";
import type { EarlierTurn } from "../voiceEntry";
import { encodePromptData } from "./ledgerPrompt";
import type { LedgerContext } from "./ledgerPrompt";
import type { ShownChanges } from "./oriChanges";
import { OriAnswer } from "./oriMessage";

export interface OriHistory extends EarlierTurn {
    readonly shown: ShownChanges;
}

const decodeAnswer = Schema.decodeUnknownOption(OriAnswer);

const answerIn = ({ structuredOutput }: ModelMessage) =>
    structuredOutput?.status === "complete" ? Option.getOrNull(decodeAnswer(structuredOutput.data)) : null;

/** What a stored message brought: the changes it proposes, and what can name a chat where nobody typed. */
export function broughtBy(message: ModelMessage) {
    const { changes = [], draft, draftId, handoff } = answerIn(message) ?? {};
    return {
        changeIds: [...(draftId === undefined ? [] : [draftId]), ...changes.map(({ id }) => id)],
        /** The phone saves it from a form of its own, and reports it under the id of the message that asked. */
        installments: handoff === "installments",
        name: draft?.kind === "entry" ? draft.merchant || draft.details || draft.categoryName : null,
    };
}

export type Brought = ReturnType<typeof broughtBy>;

const settledIn = (message: ModelMessage): object => {
    const ori: unknown = message.metadata?.["ori"];
    return Predicate.hasProperty(ori, "outcomes") && Predicate.isObject(ori.outcomes) ? ori.outcomes : {};
};

interface Turn {
    readonly answer: OriAnswer;
    readonly said: string;
    readonly settled: object;
}

function turnsOf(messages: readonly ModelMessage[]) {
    const turns: Turn[] = [];
    let said = "";
    for (const message of messages) {
        if (message.role === "user") {
            said = Predicate.isString(message.content) ? message.content : "";
        }
        const answer = answerIn(message);
        if (answer !== null) {
            turns.push({ answer, said, settled: settledIn(message) });
        }
    }
    return turns.slice(-CONTEXT_TURNS);
}

function waitingIn({ answer, said, settled }: Turn) {
    const { changes = [], draft, draftId } = answer;
    const waiting = draftId !== undefined && !Object.hasOwn(settled, draftId) ? draft : null;
    return {
        previous: waiting === null ? null : { draft: waiting, said },
        shown: {
            changes: changes.filter(({ id }) => !Object.hasOwn(settled, id)),
            draftId: waiting ? draftId : undefined,
        },
    };
}

/** Tells an answer read against one state of the chat from the same words read against another. */
export const askedOf = (context: LedgerContext, { asked, planned, previous, unfinished }: EarlierTurn) =>
    encodePromptData({ asked, context, planned, previous, unfinished });

/**
 * All the model learns of a chat, however long it is: the changes still waiting to be saved, or the question just
 * answered. A change that was saved or dropped stays out, or a correction would offer it again.
 */
export function historyOf(messages: readonly ModelMessage[]): OriHistory {
    const turns = turnsOf(messages);
    const last = turns.at(-1)?.answer;
    // A correction took the place of everything before it, even once it is saved itself.
    const since = turns.findLastIndex(({ answer }) => answer.changed !== undefined);
    const { previous, shown } = turns
        .slice(Math.max(since, 0))
        .map(waitingIn)
        .findLast((turn) => turn.previous !== null || turn.shown.changes.length > 0) ?? {
        previous: null,
        shown: { changes: [] },
    };
    const planned = shown.changes.length === 0 ? undefined : shown.changes.map(({ step }) => step);
    return last?.miss === "amount"
        ? { planned, previous: null, shown, unfinished: turns.at(-1)?.said }
        : { asked: last?.question, planned, previous, shown };
}
