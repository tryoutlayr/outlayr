import type {
    ActivityRecord,
    ModelMessage,
    RunRecord,
    StructuredOutputPart,
    TanStackMessageMetadata,
    ToolCall,
} from "@tanstack/ai";
import type { ActivityStore, MessageStore, RunStore } from "@tanstack/ai-persistence";
import type { FunctionReturnType } from "convex/server";
import * as Effect from "effect/Effect";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import * as Struct from "effect/Struct";

import { internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import type { ActionCtx } from "../convex/_generated/server";
import type { Brought } from "./lib/oriHistory";
import { runEdge } from "./lib/runEdge";
import type { saveRowsArgs } from "./oriChats.spec";
import type { Outcome } from "./tables/oriChatChanges";
import { RowKind } from "./tables/oriChatRows";

type Kind = typeof RowKind.Type;

const MediaKind = Schema.Literals(["audio", "document", "image", "video"]);
type MediaKind = typeof MediaKind.Type;

/** What Ori keeps under `metadata.ori` on a stored message. */
interface OriMetadata {
    /** The run writing the reply to this message. */
    readonly answering?: string;
    /** What came with a person's message. The files themselves are never stored. */
    readonly media?: readonly MediaKind[];
    /** By change id. A change that is missing is still waiting. */
    readonly outcomes?: Readonly<Record<string, typeof Outcome.Type>>;
    /** The person stopped the reply to this message. */
    readonly stopped?: true;
}

const isMediaList = Schema.is(Schema.Array(MediaKind));
const isMediaPart = Schema.is(Schema.Struct({ source: Schema.Unknown, type: MediaKind }));

const REMOVED = "[file]";
const DATA_URL = /data:[\w.+-]+\/[\w.+-]+(?:;[\w.+=-]+)*;base64,[\w+/=-]*/gu;
// No sentence, id or link runs this long unbroken, while the smallest photo or clip does.
const BASE64_RUN = /[\w+/-]{1024,}={0,2}/gu;
/** Convex refuses a document over 1 MiB, and a chat is read back whole on every turn. */
const MAX_ROW_BYTES = 512 * 1024;
/** Opaque text the provider needs back unchanged to accept its own earlier call. */
const PROVIDER_KEY = "thoughtSignature";

const mediaMark = (kind: MediaKind) => `[${kind}]`;
const MEDIA_MARKS = new Set<string>(MediaKind.literals.map(mediaMark));

function scrubText(key: string, text: string) {
    const withoutUrls = text.replaceAll(DATA_URL, REMOVED);
    return key === PROVIDER_KEY ? withoutUrls : withoutUrls.replaceAll(BASE64_RUN, REMOVED);
}

type RowValue = ActivityRecord | ModelMessage | Partial<RunRecord> | string | number | boolean | null | undefined;

/** A `JSON.stringify` replacer, for the fields that hold whatever an answer or an activity is made of. */
function withoutFiles(key: string, value: RowValue) {
    if (Predicate.isString(value)) {
        return scrubText(key, value);
    }
    if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
        return REMOVED;
    }
    return isMediaPart(value) ? { content: mediaMark(value.type), type: "text" } : value;
}

/** Without the copy of the answer the library only shows while it streams. */
interface StoredMessage extends Omit<ModelMessage, "structuredOutput"> {
    readonly structuredOutput?: Omit<StructuredOutputPart, "partial">;
}

const encode = (value: ActivityRecord | Partial<RunRecord> | StoredMessage) => JSON.stringify(value, withoutFiles);

// Everything a row may keep. A field the library or a tool adds is dropped until it is listed here, so neither a file
// nor a ledger row's id can reach the tables, or the model, inside one. A tool must list its fields here first.
const STORED = {
    activity: ["activityType", "content", "id", "index"],
    answer: ["data", "errorMessage", "raw", "status", "type"],
    message: ["blockOrder", "createdAt", "error", "id", "name", "role", "toolCallId"],
    run: ["cancelRequested", "error", "finishedAt", "runId", "startedAt", "status", "threadId", "usage"],
    tanstack: [
        "createdAt",
        "finishReason",
        "loopStopped",
        "model",
        "reasoningItem",
        "responseId",
        "responseItems",
        "run",
        "runId",
        "stopReason",
        "toolResultKind",
        "toolResultOutcome",
    ],
} as const;

const encodeRun = (run: Partial<RunRecord>) => encode(Struct.pick(run, STORED.run));

const hasThoughtSignature = Schema.is(Schema.Struct({ thoughtSignature: Schema.String }));

const storedCall = ({ function: { arguments: input, name }, id, metadata, type }: ToolCall): ToolCall => ({
    function: { arguments: input, name },
    id,
    type,
    ...(hasThoughtSignature(metadata) && { metadata: { thoughtSignature: metadata.thoughtSignature } }),
});

const storedContent = (content: ModelMessage["content"]): ModelMessage["content"] =>
    Array.isArray(content)
        ? content.map((part) => ({
              content: part.type === "text" ? part.content : mediaMark(part.type),
              type: "text" as const,
          }))
        : content;

const textOf = (content: ModelMessage["content"]) =>
    Predicate.isString(content)
        ? content
        : (content ?? []).flatMap((part) => (part.type === "text" ? [part.content] : [])).join(" ");

function encodeMessage(message: ModelMessage) {
    const { metadata, structuredOutput, toolCalls } = message;
    const noted: unknown = metadata?.["ori"]?.media;
    const media = new Set(isMediaList(noted) ? noted : []);
    let { content } = message;
    if (message.role === "user" && Array.isArray(content)) {
        const files = content.flatMap((part) => (part.type === "text" ? [] : [part.type]));
        const texts = content.filter((part) => part.type === "text");
        for (const kind of files) {
            media.add(kind);
        }
        const [first] = files;
        // A provider refuses an empty message, so one that was only a photo says so.
        content = first !== undefined && textOf(texts).trim() === "" ? mediaMark(first) : texts;
    }
    const tanstack: TanStackMessageMetadata | undefined = metadata?.["tanstack"];
    const kept = {
        ...(media.size > 0 && { ori: { media: [...media] } satisfies OriMetadata }),
        ...(tanstack !== undefined && { tanstack: Struct.pick(tanstack, STORED.tanstack) }),
    };
    return encode({
        ...Struct.pick(message, STORED.message),
        content: storedContent(content),
        ...(toolCalls !== undefined && { toolCalls: toolCalls.map(storedCall) }),
        ...(structuredOutput !== undefined && { structuredOutput: Struct.pick(structuredOutput, STORED.answer) }),
        ...(Object.keys(kept).length > 0 && { metadata: kept }),
    });
}

function decodeMessage(body: string): ModelMessage {
    // SAFETY: `encodeMessage` wrote this row from a ModelMessage; only its dates turn into text.
    const message = JSON.parse(body) as ModelMessage;
    // Every key keeps its place, so an untouched message encodes to the same text and is not written again.
    return { ...message, ...(message.createdAt !== undefined && { createdAt: new Date(message.createdAt) }) };
}

type Reader = (message: ModelMessage) => Brought;

/** The changes each message proposes. */
function changesOf(messages: readonly ModelMessage[], broughtBy: Reader): readonly (readonly string[])[] {
    let asked: string | undefined;
    return messages.map((message) => {
        if (message.role === "user") {
            asked = message.id;
        }
        const { changeIds, installments } = broughtBy(message);
        return installments && asked !== undefined ? [...changeIds, asked] : changeIds;
    });
}

/** Notes on each message whose reply runs or was stopped. None of it is stored with the message. */
function withReplies(
    messages: readonly ModelMessage[],
    { running, stopped }: FunctionReturnType<typeof internal.oriChats.replies>
) {
    const stops = new Set(stopped);
    return messages.map((message) => {
        if (message.role !== "user" || message.id === undefined) {
            return message;
        }
        const noted: OriMetadata = {
            ...(running?.messageId === message.id && { answering: running.runId }),
            ...(stops.has(message.id) && { stopped: true }),
        };
        return Object.keys(noted).length === 0
            ? message
            : { ...message, metadata: { ...message.metadata, ori: { ...message.metadata?.["ori"], ...noted } } };
    });
}

/** Every row of an answer gets them: a reload joins an answer's rows and keeps only the metadata of the first. */
function withOutcomes(
    messages: readonly ModelMessage[],
    settled: ReadonlyMap<string, typeof Outcome.Type>,
    broughtBy: Reader
) {
    const changes = changesOf(messages, broughtBy);
    let answer: Record<string, typeof Outcome.Type> = {};
    const answers = messages.map((message, index) => {
        if (message.role === "user") {
            answer = {};
        }
        for (const changeId of changes[index] ?? []) {
            const outcome = settled.get(changeId);
            if (outcome !== undefined) {
                answer[changeId] = outcome;
            }
        }
        return { message, outcomes: answer };
    });
    return answers.map(({ message, outcomes }) =>
        message.role === "assistant" && Object.keys(outcomes).length > 0
            ? { ...message, metadata: { ...message.metadata, ori: { outcomes } satisfies OriMetadata } }
            : message
    );
}

const TITLE_LENGTH = 60;

/** The first thing the person typed or, when it was all photos, what the first of them was of. Cut at a word. */
function titleOf(messages: readonly ModelMessage[], broughtBy: Reader) {
    const typed = messages.flatMap(({ content, role }) => (role === "user" ? [textOf(content)] : []));
    const text = [...typed, ...messages.map((message) => broughtBy(message).name ?? "")]
        .map((words) => scrubText("", words).replaceAll(/\s+/gu, " ").trim())
        .find((words) => words !== "" && !MEDIA_MARKS.has(words));
    const letters = [...(text ?? "")];
    if (text === undefined || letters.length <= TITLE_LENGTH) {
        return text ?? null;
    }
    const cut = letters.slice(0, TITLE_LENGTH).join("");
    const lastSpace = cut.lastIndexOf(" ");
    return `${lastSpace > 0 ? cut.slice(0, lastSpace) : cut}…`;
}

/** A person's message as `accept` stores it, before anything is read or charged. */
export const questionOf = (message: ModelMessage, broughtBy: Reader) => ({
    message: encodeMessage(message),
    title: titleOf([message], broughtBy),
});

const parseRun = (record: string): RunRecord => JSON.parse(record);

const parseActivity = (body: string): ActivityRecord => JSON.parse(body);

interface Row {
    readonly body: string;
    readonly changeIds: readonly string[];
}

interface Stored {
    readonly bodies: readonly string[];
    readonly revision: number;
}

/** Another reply was saved in this chat since this request read it. Saving over it would erase that turn. */
export class ChatChanged extends Schema.TaggedError<ChatChanged>()("ChatChanged", {}) {
    override get message(): string {
        return "Another reply was saved in this chat meanwhile";
    }
}

export class RowTooLarge extends Schema.TaggedError<RowTooLarge>()("RowTooLarge", {
    bytes: Schema.Number,
    kind: RowKind,
}) {
    override get message(): string {
        return `One ${this.kind} of a chat takes ${this.bytes} bytes, over the ${MAX_ROW_BYTES} it may`;
    }
}

/** The answer was not stored: its chat was deleted, its reply was stopped, or it had been declared dead. */
export class AnswerNotStored extends Schema.TaggedError<AnswerNotStored>()("AnswerNotStored", {}) {
    override get message(): string {
        return "The reply ended before its answer was stored";
    }
}

export class NotAccepted extends Schema.TaggedError<NotAccepted>()("NotAccepted", {}) {
    override get message(): string {
        return "A chat can only be saved by a message that was accepted in it";
    }
}

/** What `accept` answered for the message of this request. */
interface Accepted {
    readonly chatId: Id<"oriChats">;
    readonly record: string;
    readonly run: Id<"oriChatRuns">;
}

/** What a finished answer comes to: whether it is worth a capture, and the changes it replaced. */
type Answer = NonNullable<Schema.Struct.Type<typeof saveRowsArgs>["answer"]>;

/**
 * TanStack AI's stores over the `oriChats` tables, for one request of one person. `userId` comes from
 * `optionalBillingId`; every read and write is limited to it. `broughtBy` reads what a message proposes. Only a request
 * whose message was accepted can write, and only in the chat it was accepted in.
 */
export function oriPersistence(
    ctx: Pick<ActionCtx, "runMutation" | "runQuery">,
    userId: string,
    broughtBy: Reader,
    accepted: Accepted | null = null
) {
    const known = { activity: new Map<string, Stored>(), message: new Map<string, Stored>() };
    let answer: Answer | null = null;
    let stored = false;

    const loadPage = (threadId: string, kind: Kind, cursor: string | null) =>
        Effect.promise(() => ctx.runQuery(internal.oriChats.loadRows, { cursor, kind, threadId, userId }));

    const load = Effect.fn("OriPersistence.load")(function* load(threadId: string, kind: Kind) {
        let first = yield* loadPage(threadId, kind, null);
        let bodies = [...first.bodies];
        let { cursor } = first;
        while (cursor !== null) {
            const page = yield* loadPage(threadId, kind, cursor);
            if (page.revision === first.revision) {
                bodies.push(...page.bodies);
                ({ cursor } = page);
            } else {
                // Another device saved between two pages.
                first = yield* loadPage(threadId, kind, null);
                bodies = [...first.bodies];
                ({ cursor } = first);
            }
        }
        known[kind].set(threadId, { bodies, revision: first.revision });
        return bodies;
    });

    const loadOutcomes = (threadId: string, cursor: string | null) =>
        Effect.promise(() => ctx.runQuery(internal.oriChats.outcomes, { cursor, threadId, userId }));

    const settledIn = Effect.fn("OriPersistence.settledIn")(function* settledIn(threadId: string) {
        let { cursor, outcomes } = yield* loadOutcomes(threadId, null);
        const settled = [...outcomes];
        while (cursor !== null) {
            ({ cursor, outcomes } = yield* loadOutcomes(threadId, cursor));
            settled.push(...outcomes);
        }
        return new Map(settled.map(({ changeId, outcome }) => [changeId, outcome]));
    });

    const save = Effect.fn("OriPersistence.save")(function* save(
        threadId: string,
        kind: Kind,
        rows: readonly Row[],
        chat: Pick<Schema.Struct.Type<typeof saveRowsArgs>, "about" | "asked" | "title">
    ) {
        if (accepted === null) {
            return yield* new NotAccepted();
        }
        const { chatId, run } = accepted;
        const finished = kind === "message" ? answer : null;
        if (!known[kind].has(threadId)) {
            yield* load(threadId, kind);
        }
        const { bodies, revision } = known[kind].get(threadId) ?? { bodies: [], revision: 0 };
        const changed = rows.flatMap((row, position) => (row.body === bodies[position] ? [] : [{ ...row, position }]));
        if (finished === null && changed.length === 0 && rows.length === bodies.length) {
            return;
        }
        for (const { body } of changed) {
            const bytes = new TextEncoder().encode(body).byteLength;
            if (bytes > MAX_ROW_BYTES) {
                return yield* new RowTooLarge({ bytes, kind });
            }
        }
        const mentioned = new Set(rows.flatMap(({ changeIds }) => changeIds));
        const replaced = kind === "message" && bodies.some((body, position) => body !== rows[position]?.body);
        const before = replaced ? changesOf(bodies.map(decodeMessage), broughtBy).flat() : [];
        const withdrawn = new Set(before.filter((changeId) => !mentioned.has(changeId)));
        const result = yield* Effect.promise(() =>
            ctx.runMutation(internal.oriChats.saveRows, {
                ...chat,
                answer: finished,
                changed,
                chatId,
                kind,
                length: rows.length,
                revision,
                run,
                userId,
                withdrawn: [...withdrawn],
            })
        );
        if (result.status === "stale") {
            // What was read stays as it was, so every later save of this request is refused too.
            return yield* new ChatChanged();
        }
        if (result.status === "saved") {
            known[kind].set(threadId, { bodies: rows.map((row) => row.body), revision: result.revision });
            stored ||= finished !== null;
        } else if (finished !== null) {
            return yield* new AnswerNotStored();
        }
    });

    const repliesIn = (threadId: string) => ctx.runQuery(internal.oriChats.replies, { threadId, userId });
    type Replies = Awaited<ReturnType<typeof repliesIn>>;
    let ended: Promise<readonly [ReadonlyMap<string, typeof Outcome.Type>, Replies]> | null = null;

    const messages: MessageStore = {
        async loadThread(threadId: string) {
            // Nobody else writes in the chat while an accepted message is answered, so it is read once.
            const read = accepted === null ? undefined : known.message.get(threadId)?.bodies;
            const bodies = read ?? (await runEdge(load(threadId, "message")));
            if (bodies.length === 0) {
                return [];
            }
            ended ??= Promise.all([runEdge(settledIn(threadId)), repliesIn(threadId)]);
            const [settled, replies] = await ended;
            return withOutcomes(withReplies(bodies.map(decodeMessage), replies), settled, broughtBy);
        },
        async saveThread(threadId, thread) {
            const changes = changesOf(thread, broughtBy);
            const rows = thread.map((message, index) => ({
                body: encodeMessage(message),
                changeIds: changes[index] ?? [],
            }));
            const about = thread.some((message) => broughtBy(message).installments) ? "installments" : null;
            const asked = thread.findLast(({ role }) => role === "user")?.id ?? null;
            await runEdge(save(threadId, "message", rows, { about, asked, title: titleOf(thread, broughtBy) }));
        },
    };

    const activities: ActivityStore = {
        async loadActivities(threadId) {
            const bodies = await runEdge(load(threadId, "activity"));
            return bodies.map(parseActivity);
        },
        async saveActivities(threadId, list) {
            const rows = list.map((activity) => ({
                body: encode(Struct.pick(activity, STORED.activity)),
                changeIds: [],
            }));
            await runEdge(save(threadId, "activity", rows, { about: null, asked: null, title: null }));
        },
    };

    const runs: RunStore = {
        // The run began when its message was accepted, before the library was asked anything.
        createOrResume: () =>
            accepted === null ? Promise.reject(new NotAccepted()) : Promise.resolve(parseRun(accepted.record)),
        async findActiveRun(threadId) {
            const record = await ctx.runQuery(internal.oriChats.activeRun, { threadId, userId });
            return record === null ? null : parseRun(record);
        },
        async get(runId) {
            const record = await ctx.runQuery(internal.oriChats.getRun, { runId, userId });
            return record === null ? null : parseRun(record);
        },
        async update(runId, patch) {
            const { status } = patch;
            await ctx.runMutation(internal.oriChats.updateRun, { patch: encodeRun(patch), runId, status, userId });
        },
    };

    return {
        /** The next save of the messages holds the finished answer. */
        answered: (finished: Answer) => {
            answer = finished;
        },
        /** Whether the finished answer is in the chat. */
        stored: () => stored,
        stores: { activities, messages, runs },
    };
}
