import type { ActivityRecord, ModelMessage, RunRecord } from "@tanstack/ai";
import type { ActivityStore, AIPersistence, MessageStore, RunStore } from "@tanstack/ai-persistence";
import * as Effect from "effect/Effect";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";

import { internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import type { ActionCtx } from "../convex/_generated/server";
import { runEdge } from "./lib/runEdge";
import type { Outcome } from "./tables/oriChatChanges";
import type { RowKind } from "./tables/oriChatRows";

type Kind = typeof RowKind.Type;

const MediaKind = Schema.Literals(["audio", "document", "image", "video"]);
type MediaKind = typeof MediaKind.Type;

/** What Ori keeps under `metadata.ori` on a stored message. */
interface OriMetadata {
    /** What came with a person's message. The files themselves are never stored. */
    readonly media?: readonly MediaKind[];
    /** By change id. A change that is missing is still waiting. */
    readonly outcomes?: Readonly<Record<string, typeof Outcome.Type>>;
}

const isMediaList = Schema.is(Schema.Array(MediaKind));
const isMediaPart = Schema.is(Schema.Struct({ source: Schema.Unknown, type: MediaKind }));

const REMOVED = "[file]";
const DATA_URL = /data:[\w.+-]+\/[\w.+-]+(?:;[\w.+=-]+)*;base64,[\w+/=-]*/gu;
// No sentence, id or link runs this long unbroken, while the smallest photo or clip does.
const BASE64_RUN = /[\w+/-]{1024,}={0,2}/gu;
/** Opaque text the provider needs back unchanged to accept its own earlier reasoning. */
const PROVIDER_KEYS = new Set(["encryptedValue", "signature", "thoughtSignature"]);

const mediaMark = (kind: MediaKind) => `[${kind}]`;
const MEDIA_MARKS = new Set<string>(MediaKind.literals.map(mediaMark));

function scrubText(key: string, text: string) {
    const withoutUrls = text.replaceAll(DATA_URL, REMOVED);
    return PROVIDER_KEYS.has(key) ? withoutUrls : withoutUrls.replaceAll(BASE64_RUN, REMOVED);
}

type RowValue = ActivityRecord | ModelMessage | Partial<RunRecord> | string | number | boolean | null | undefined;

/** A `JSON.stringify` replacer, so it sees every value of a row however deep a tool or provider put it. */
function withoutFiles(key: string, value: RowValue) {
    if (Predicate.isString(value)) {
        return scrubText(key, value);
    }
    if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
        return REMOVED;
    }
    return isMediaPart(value) ? { content: mediaMark(value.type), type: "text" } : value;
}

const encode = (value: ActivityRecord | ModelMessage | Partial<RunRecord>) => JSON.stringify(value, withoutFiles);

const textOf = (content: ModelMessage["content"]) =>
    Predicate.isString(content)
        ? content
        : (content ?? []).flatMap((part) => (part.type === "text" ? [part.content] : [])).join(" ");

function encodeMessage({ metadata, ...message }: ModelMessage) {
    const { ori, ...others } = metadata ?? {};
    const noted: unknown = ori?.media;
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
    const kept = { ...others, ...(media.size > 0 && { ori: { media: [...media] } satisfies OriMetadata }) };
    return encode({ ...message, content, ...(Object.keys(kept).length > 0 && { metadata: kept }) });
}

function decodeMessage(body: string): ModelMessage {
    // SAFETY: `encodeMessage` wrote this row from a ModelMessage; only its dates turn into text.
    const message = JSON.parse(body) as ModelMessage;
    // Every key keeps its place, so an untouched message encodes to the same text and is not written again.
    return { ...message, ...(message.createdAt !== undefined && { createdAt: new Date(message.createdAt) }) };
}

/** Every row of an answer gets them: a reload joins an answer's rows and keeps only the metadata of the first. */
function withOutcomes(
    messages: readonly ModelMessage[],
    settled: ReadonlyMap<string, typeof Outcome.Type>,
    changeIdsIn: (message: ModelMessage) => readonly string[]
) {
    let answer: Record<string, typeof Outcome.Type> = {};
    const answers = messages.map((message) => {
        if (message.role === "user") {
            answer = {};
        }
        for (const changeId of changeIdsIn(message)) {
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

/** The first thing the person typed, cut at a word. */
function titleOf(messages: readonly ModelMessage[]) {
    for (const { content, role } of messages) {
        const text = scrubText("", textOf(content)).replaceAll(/\s+/gu, " ").trim();
        if (role !== "user" || text === "" || MEDIA_MARKS.has(text)) {
            continue;
        }
        const letters = [...text];
        if (letters.length <= TITLE_LENGTH) {
            return text;
        }
        const cut = letters.slice(0, TITLE_LENGTH).join("");
        const lastSpace = cut.lastIndexOf(" ");
        return `${lastSpace > 0 ? cut.slice(0, lastSpace) : cut}…`;
    }
    return null;
}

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

const SAVE_TRIES = 4;

export class ChatContended extends Schema.TaggedError<ChatContended>()("ChatContended", {}) {
    override get message(): string {
        return "Other devices kept writing to this chat";
    }
}

/**
 * TanStack AI's stores over the `oriChats` tables, for one request of one person. `userId` comes from
 * `optionalBillingId`; every read and write is limited to it. `changeIdsIn` lists the changes a message proposes.
 */
export function oriPersistence(
    ctx: Pick<ActionCtx, "runMutation" | "runQuery">,
    userId: string,
    changeIdsIn: (message: ModelMessage) => readonly string[]
) {
    // The first id seen stays, so the last save of a reply does not recreate a chat deleted meanwhile.
    const chatIds = new Map<string, Id<"oriChats">>();
    const runIds = new Map<string, string>();
    const known = { activity: new Map<string, Stored>(), message: new Map<string, Stored>() };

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
        if (first.chatId !== null && !chatIds.has(threadId)) {
            chatIds.set(threadId, first.chatId);
        }
        const stored = { bodies, revision: first.revision } satisfies Stored;
        known[kind].set(threadId, stored);
        return { ...stored, settled: first.settled };
    });

    const save = Effect.fn("OriPersistence.save")(function* save(
        threadId: string,
        kind: Kind,
        rows: readonly Row[],
        title: string | null
    ) {
        for (let attempt = 0; attempt < SAVE_TRIES; attempt += 1) {
            const stored = known[kind].get(threadId) ?? (yield* load(threadId, kind));
            const changed = rows.flatMap((row, position) =>
                row.body === stored.bodies[position] ? [] : [{ ...row, position }]
            );
            if (changed.length === 0 && rows.length === stored.bodies.length) {
                return;
            }
            const result = yield* Effect.promise(() =>
                ctx.runMutation(internal.oriChats.saveRows, {
                    changed,
                    chatId: chatIds.get(threadId) ?? null,
                    kind,
                    length: rows.length,
                    revision: stored.revision,
                    runId: runIds.get(threadId) ?? null,
                    storedLength: stored.bodies.length,
                    threadId,
                    title,
                    userId,
                })
            );
            if (result.status === "saved") {
                chatIds.set(threadId, result.chatId);
                known[kind].set(threadId, { bodies: rows.map((row) => row.body), revision: result.revision });
                return;
            }
            if (result.status === "gone") {
                return;
            }
            known[kind].delete(threadId);
        }
        return yield* new ChatContended();
    });

    const messages: MessageStore = {
        async loadThread(threadId: string) {
            const { bodies, settled } = await runEdge(load(threadId, "message"));
            return withOutcomes(
                bodies.map(decodeMessage),
                new Map(settled.map(({ changeId, outcome }) => [changeId, outcome])),
                changeIdsIn
            );
        },
        async saveThread(threadId, thread) {
            const rows = thread.map((message) => ({ body: encodeMessage(message), changeIds: changeIdsIn(message) }));
            await runEdge(save(threadId, "message", rows, titleOf(thread)));
        },
    };

    const activities: ActivityStore = {
        async loadActivities(threadId) {
            const { bodies } = await runEdge(load(threadId, "activity"));
            return bodies.map(parseActivity);
        },
        async saveActivities(threadId, list) {
            const rows = list.map((activity) => ({ body: encode(activity), changeIds: [] }));
            await runEdge(save(threadId, "activity", rows, null));
        },
    };

    const runs: RunStore = {
        async createOrResume(input) {
            const { runId, status = "running", threadId } = input;
            runIds.set(threadId, runId);
            const record = encode({ ...input, status });
            return parseRun(
                await ctx.runMutation(internal.oriChats.openRun, { record, runId, status, threadId, userId })
            );
        },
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
            await ctx.runMutation(internal.oriChats.updateRun, { patch: encode(patch), runId, status, userId });
        },
    };

    return { stores: { activities, messages, runs } } satisfies AIPersistence;
}
