import { OriAnswer, OriChange, OriWorkContent } from "@outlayr/backend/confect/lib/oriMessage";
import { PlanStep } from "@outlayr/backend/confect/lib/voiceDraft";
import type { UIMessage } from "@tanstack/ai-react";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";

import type { OriPastChange, OriStage, OriTouch } from "@/components/ori/ori-chat-props";
import type {
    DraftField,
    DraftMiss,
    Guide,
    OpenScreen,
    ReceiptDraft,
    VoiceDraft,
    VoiceQuestion,
    VoiceQuote,
} from "@/lib/cloud-ai";

import type { VoiceFailure } from "./voice-entry";

type Outcome = "dropped" | "saved" | "undone";

/** A field that has not arrived is missing. */
type DraftSoFar = Partial<Omit<Extract<VoiceDraft, { kind: "entry" }>, "kind">> &
    Partial<Omit<Extract<VoiceDraft, { kind: "transfer" }>, "kind">> & { kind?: VoiceDraft["kind"] };

/** A change that waits to be saved or dropped. */
export interface WaitingChange {
    /** What it was before this reply changed it. */
    before: PlanStep | null;
    /** The fields this reply set, when it corrected a single change. */
    changed: readonly DraftField[] | null;
    /** While its fields still arrive. `step` takes over once all of them are here. */
    fields: DraftSoFar | null;
    /** What the server calls it. A correction gives it another. */
    id: string;
    /** The first id it ever had, so its row stays the same through every correction. */
    key: string;
    quotes: readonly VoiceQuote[] | null;
    receipt: ReceiptDraft | null;
    step: PlanStep | null;
    /** The last reply wrote to it. */
    touched: boolean;
    /** The last message whose answer proposed it. */
    turn: string;
}

export type WholeReply =
    | { changes: readonly TurnChange[]; kind: "changed"; touched: readonly OriTouch[] }
    | { kind: "answered"; question: VoiceQuestion }
    | {
          guide: Guide | null;
          handoff: "installments" | null;
          kind: "missed";
          miss: DraftMiss;
          open: OpenScreen | null;
      };

export type ChatReply =
    | WholeReply
    /** The stage is null until the server says it has the message. */
    | { kind: "working"; stage: OriStage | null }
    | { kind: "failed"; reason: VoiceFailure }
    | { kind: "stopped" };

export interface TurnChange {
    fate: Exclude<OriPastChange["fate"], "deleted">;
    id: string;
    step: PlanStep;
}

export interface ChatTurn {
    at: Date | null;
    id: string;
    /** It came with a photo, which only the phone that sent it still has. */
    photo: boolean;
    reply: ChatReply;
    text: string;
}

export interface ChatReading {
    turns: readonly ChatTurn[];
    waiting: readonly WaitingChange[];
}

/** What this phone knows of a chat beyond its messages, by the id of the person's message. */
export interface ChatFacts {
    failures: ReadonlyMap<string, VoiceFailure>;
    /** Not sent yet, or taken back. */
    hidden: ReadonlySet<string>;
    outcomes: ReadonlyMap<string, Outcome>;
    stopped: ReadonlySet<string>;
    /** The last message is still being answered. */
    working: boolean;
}

const decodeAnswer = Schema.decodeUnknownOption(OriAnswer);
const decodeWork = Schema.decodeUnknownOption(OriWorkContent);
const isChange = Schema.is(OriChange);
const isStep = Schema.is(PlanStep);

/** What the server stores in place of a photo or a recording that came without words. */
const MEDIA_MARKS = new Set(["[audio]", "[image]"]);

interface Named {
    fields: DraftSoFar | null;
    id: string;
    replaces: string | undefined;
    step: PlanStep | null;
}

/** An answer, whole or still arriving. */
type AnswerSoFar = Partial<OriAnswer>;

function changesIn({ changes, draft, draftId, draftReplaces }: AnswerSoFar): Named[] {
    if (draft !== undefined && draft !== null && draftId !== undefined) {
        const step = { do: "add" as const, draft };
        const whole = isStep(step);
        return [{ fields: whole ? null : draft, id: draftId, replaces: draftReplaces, step: whole ? step : null }];
    }
    // A newer server can send steps this build cannot carry out, and half a plan is not what was asked.
    const known = changes?.every((change) => isChange(change)) ? changes : [];
    return known.map(({ id, replaces, step }) => ({ fields: null, id, replaces, step }));
}

type AnswerPart = Extract<UIMessage["parts"][number], { type: "structured-output" }>;

const answerPart = (replies: readonly UIMessage[]) =>
    replies.flatMap(({ parts }) => parts).findLast((part): part is AnswerPart => part.type === "structured-output");

/** Read once: a long chat goes through all of its answers again for every piece of the next one. */
const answers = new WeakMap<AnswerPart, OriAnswer | null>();

function wholeAnswer(replies: readonly UIMessage[]): OriAnswer | null {
    const part = answerPart(replies);
    if (part?.status !== "complete") {
        return null;
    }
    const known = answers.get(part);
    const answer = known === undefined ? Option.getOrNull(decodeAnswer(part.data)) : known;
    answers.set(part, answer);
    return answer;
}

function arrivingAnswer(replies: readonly UIMessage[]): AnswerSoFar {
    const partial = answerPart(replies)?.partial;
    // SAFETY: the server only streams keys of an answer, each with its final value.
    return Predicate.isObject(partial) ? (partial as AnswerSoFar) : {};
}

function stageIn(replies: readonly UIMessage[]): OriStage | null {
    const work = replies
        .flatMap(({ parts }) => parts)
        .findLast((part) => part.type === "activity" && part.activityType === "ori.work");
    const content = work?.type === "activity" ? Option.getOrNull(decodeWork(work.content)) : null;
    if (content === null) {
        return null;
    }
    return { kind: content.stage };
}

function touchedKind({ fields, step }: Pick<Named, "fields" | "step">): OriTouch["what"] {
    const draft = step?.do === "add" ? step.draft : fields;
    if (draft !== null) {
        if (draft.kind === "transfer") {
            return "transfer";
        }
        return "income" in draft && draft.income === true ? "income" : "expense";
    }
    if (step?.do === "edit" || step?.do === "delete") {
        return step.find.kind === "entry" ? "other" : step.find.kind;
    }
    return step?.do === "account" ? "account" : "other";
}

/** Puts an answer over the changes that wait, as the server did: see `droppedBy` and `changeNamer` there. */
function answered(
    waiting: readonly WaitingChange[],
    answer: AnswerSoFar,
    turn: string,
    { outcomes, whole }: { outcomes: ChatFacts["outcomes"]; whole: boolean }
) {
    const named = changesIn(answer);
    const next = waiting.map((change) => ({ ...change, before: null, changed: null, touched: false }));
    if (named.length === 0) {
        return { brought: [], next, replaced: [], touched: [] };
    }
    const brought: string[] = [];
    const replaced: string[] = [];
    const touched: OriTouch[] = [];
    const kept = new Set(named.flatMap(({ id, replaces }) => [id, replaces]));
    const shown = next.findLast(({ id }) => !outcomes.has(id))?.turn;
    // Only the end tells whether what was left out is gone or just not written yet.
    const corrects = whole && answer.changed !== undefined;
    const result: WaitingChange[] = next.filter((change) => {
        const gone = corrects && change.turn === shown && !outcomes.has(change.id) && !kept.has(change.id);
        if (gone) {
            touched.push({ how: "removed", what: touchedKind(change) });
        }
        return !gone;
    });
    for (const { fields, id, replaces, step } of named) {
        const at = result.findIndex((change) => change.id === id || change.id === replaces);
        const before = result[at];
        const same = before?.id === id;
        const change: WaitingChange = {
            before: same ? null : (before?.step ?? null),
            changed: answer.changed ?? null,
            fields,
            id,
            key: before?.key ?? id,
            quotes: answer.quotes ?? null,
            receipt: answer.receipt ?? null,
            step,
            touched: !same,
            turn,
        };
        if (before === undefined) {
            result.push(change);
        } else {
            result[at] = same ? { ...before, turn } : change;
        }
        if (!same) {
            brought.push(id);
            if (before !== undefined) {
                replaced.push(before.id);
            }
            touched.push({ how: before === undefined ? "added" : "changed", what: touchedKind(change) });
        }
    }
    return { brought, next: result, replaced, touched };
}

interface Exchange {
    asked: UIMessage;
    replies: UIMessage[];
}

function exchangesOf(messages: readonly UIMessage[], hidden: ReadonlySet<string>): Exchange[] {
    const exchanges: Exchange[] = [];
    for (const message of messages) {
        if (message.role === "user") {
            exchanges.push({ asked: message, replies: [] });
        } else {
            exchanges.at(-1)?.replies.push(message);
        }
    }
    return exchanges.filter(({ asked }) => !hidden.has(asked.id));
}

function mediaIn({ metadata, parts }: UIMessage) {
    const ori: unknown = metadata?.["ori"];
    const stored = Predicate.hasProperty(ori, "media") && Array.isArray(ori.media) && ori.media.includes("image");
    return stored || parts.some(({ type }) => type === "image");
}

/** The server says so of a reply that ended without an answer, on this phone or on another. */
export function wasStopped({ metadata }: UIMessage) {
    const ori: unknown = metadata?.["ori"];
    return Predicate.hasProperty(ori, "stopped") && ori.stopped === true;
}

/** The run the server says is writing the reply to this message. */
export function runAnswering({ metadata }: UIMessage) {
    const ori: unknown = metadata?.["ori"];
    return Predicate.hasProperty(ori, "answering") && Predicate.isString(ori.answering) ? ori.answering : null;
}

const wordsIn = ({ parts }: UIMessage) =>
    parts
        .flatMap((part) => (part.type === "text" && !MEDIA_MARKS.has(part.content) ? [part.content] : []))
        .join(" ")
        .trim();

/** Null for an answer that says nothing this build can show. */
function replyTo(
    answer: OriAnswer,
    { brought, touched }: { brought: readonly string[]; touched: readonly OriTouch[] }
): WholeReply | null {
    const { guide, handoff, miss, open, question } = answer;
    const steps = changesIn(answer).flatMap(({ id, step }) => (step === null ? [] : [{ id, step }]));
    if (steps.length > 0) {
        // An answer repeats the whole draft, and each message only speaks for what it brought.
        const own = touched.length === 0 ? steps : steps.filter(({ id }) => brought.includes(id));
        return { changes: own.map((change) => ({ ...change, fate: "waiting" })), kind: "changed", touched };
    }
    if (question !== undefined) {
        return { kind: "answered", question };
    }
    return miss === undefined
        ? null
        : { guide: guide ?? null, handoff: handoff ?? null, kind: "missed", miss, open: open ?? null };
}

/** The outcomes the server put on the answers when the chat was opened. */
export function storedOutcomes(messages: readonly UIMessage[]): Map<string, Outcome> {
    return new Map(
        messages.flatMap(({ metadata }) => {
            const outcomes: Record<string, Outcome> | undefined = metadata?.["ori"]?.outcomes;
            return Object.entries(outcomes ?? {});
        })
    );
}

/** The turns of a chat, and the changes in it nobody saved or dropped yet. */
export function readChat(messages: readonly UIMessage[], facts: ChatFacts): ChatReading {
    const { failures, hidden, outcomes, stopped, working } = facts;
    const exchanges = exchangesOf(messages, hidden);
    let waiting: readonly WaitingChange[] = [];
    const replaced = new Set<string>();
    const noteReplaced = (read: { replaced: readonly string[] }) => {
        for (const id of read.replaced) {
            replaced.add(id);
        }
    };
    const turns = exchanges.map(({ asked, replies }, index): ChatTurn => {
        const { createdAt, id } = asked;
        const at = createdAt ?? replies.find((reply) => reply.createdAt !== undefined)?.createdAt ?? null;
        const turn = { at, id, photo: mediaIn(asked), text: wordsIn(asked) };
        if (working && index === exchanges.length - 1) {
            const answer = wholeAnswer(replies);
            const read = answered(waiting, answer ?? arrivingAnswer(replies), id, { outcomes, whole: answer !== null });
            waiting = read.next;
            noteReplaced(read);
            return { ...turn, reply: { kind: "working", stage: stageIn(replies) } };
        }
        if (stopped.has(id)) {
            return { ...turn, reply: { kind: "stopped" } };
        }
        const answer = wholeAnswer(replies);
        const failure = failures.get(id);
        if (answer === null && wasStopped(asked)) {
            return { ...turn, reply: { kind: "stopped" } };
        }
        // All of it can arrive before the server fails to store it, and then it is not an answer to save from.
        if (answer === null || failure !== undefined) {
            return { ...turn, reply: { kind: "failed", reason: failure ?? "provider" } };
        }
        const read = answered(waiting, answer, id, { outcomes, whole: true });
        waiting = read.next;
        noteReplaced(read);
        const reply = replyTo(answer, read);
        return { ...turn, reply: reply ?? { kind: "failed", reason: "unclear" } };
    });
    const open = new Set(waiting.map(({ id }) => id));
    // A corrected change lives on under a new id, where its fate is told.
    const livesOn = (id: string) => replaced.has(id) && (outcomes.get(id) ?? "dropped") === "dropped";
    const settled = (changes: readonly TurnChange[]): TurnChange[] =>
        changes
            .filter(({ id }) => !livesOn(id))
            .map(({ id, step }) => ({
                fate: outcomes.get(id) ?? (open.has(id) ? "waiting" : "dropped"),
                id,
                step,
            }));
    const known = <Reply extends ChatReply>(reply: Reply): Reply =>
        "changes" in reply ? { ...reply, changes: settled(reply.changes) } : reply;
    return {
        turns: turns.map(({ reply, ...turn }) => ({
            ...turn,
            reply: known(reply),
        })),
        waiting: waiting.filter(({ id }) => !outcomes.has(id)),
    };
}

/** The chat as the server keeps it, with the turns that came after it was read. */
export function withSaved(messages: readonly UIMessage[], saved: readonly UIMessage[]): UIMessage[] {
    const known = new Set(saved.map(({ id }) => id));
    const since = messages.findIndex(({ id, role }) => role === "user" && !known.has(id));
    return [...saved, ...(since === -1 ? [] : messages.slice(since))];
}

/** How a change reads by itself, without the ledger. `currency` is what an amount is in when none was said. */
export function proposalOf(step: PlanStep, currency: string): Pick<OriPastChange, "money" | "name"> {
    const money = (amount: number | null, said: string | null) =>
        amount === null ? null : { amount, currency: said ?? currency };
    switch (step.do) {
        case "add": {
            const { draft } = step;
            const name =
                draft.kind === "entry"
                    ? draft.merchant || (draft.categoryName ?? "")
                    : [draft.fromAccountName, draft.toAccountName].filter(Boolean).join(" → ");
            return { money: money(draft.amount, draft.currency), name };
        }
        case "delete":
        case "edit": {
            const { accountName, amount, categoryName, matching } = step.find;
            const name = matching ?? categoryName ?? accountName ?? "";
            return step.do === "edit"
                ? { money: money(step.set.amount, step.set.currency), name }
                : { money: money(amount, null), name };
        }
        case "account":
        case "goal": {
            return { money: money(step.amount, step.currency), name: step.name ?? step.matching ?? "" };
        }
        case "budget": {
            return { money: money(step.amount, step.currency), name: step.categoryName ?? "" };
        }
        case "category": {
            return { money: null, name: step.name };
        }
        case "debt": {
            return { money: money(step.amount, step.currency), name: step.person };
        }
        case "payday": {
            return { money: money(step.amount, step.currency), name: step.name ?? "" };
        }
        case "payment": {
            return { money: money(step.amount, step.currency), name: step.matching ?? "" };
        }
        case "setting": {
            return { money: null, name: "" };
        }
        default: {
            return step satisfies never;
        }
    }
}
