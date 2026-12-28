import { AnswerAdapter } from "@outlayr/ai/answer";
import type { AnswerEvent } from "@outlayr/ai/answer";
import { closedJsonSchema, generateObjectStream } from "@outlayr/ai/generate";
import type { TextModel } from "@outlayr/ai/model";
import { quietErrors } from "@outlayr/ai/quiet-logger";
import { route } from "@outlayr/model-router/route";
import {
    chat,
    chatParamsFromRequestBody,
    resumeServerSentEventsResponse,
    resolveResumeRunId,
    toServerSentEventsResponse,
} from "@tanstack/ai";
import type { ChatMiddleware, UIMessage } from "@tanstack/ai";
import { reconstructChat, withPersistence } from "@tanstack/ai-persistence";
import * as Clock from "effect/Clock";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";

import { internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import type { ActionCtx } from "../convex/_generated/server";
import { openAiGate } from "./lib/aiGate";
import type { AiRefusal } from "./lib/aiGate";
import { optionalBillingId } from "./lib/auth";
import { settleAdmission } from "./lib/captures";
import type { LedgerContext } from "./lib/ledgerPrompt";
import { answerWriter } from "./lib/oriAnswer";
import { onlyStored, replyLog } from "./lib/oriCapture";
import { droppedBy } from "./lib/oriChanges";
import { askedOf, historyOf } from "./lib/oriHistory";
import type { OriHistory } from "./lib/oriHistory";
import { OriAnswer, oriWork } from "./lib/oriMessage";
import type { OriWorkContent } from "./lib/oriMessage";
import { readSight } from "./lib/oriSight";
import { runEdge } from "./lib/runEdge";
import { sha256Hex } from "./lib/sha256Hex";
import type { ProposedDraft } from "./lib/voiceDraft";
import { asAccepted, closeDeadRun, oriChats } from "./oriStores";
import { cancelOriStream, ORI_STREAM_BATCH_WAIT_MS, oriStreamLog } from "./oriStreamLog.adapter";
import { ChangeOutcome } from "./tables/oriChatChanges";
import {
    countsAsResult,
    ModelOutput,
    PARSE_TIMEOUT_MS,
    proposeDraft,
    turnMessages,
    VOICE_INSTRUCTIONS,
} from "./voiceEntry";
import { LookInput, SpeakTextInput } from "./voiceEntry.spec";

const REFUSED = {
    // Another reply is being written in this chat. The message that was refused can be sent again after it.
    busy: 423,
    gone: 410,
    invalid: 400,
    notConfigured: 503,
    notEntitled: 402,
    rateLimited: 429,
    // This message was answered, or this very request already ended. The saved chat says how.
    settled: 409,
    unauthenticated: 401,
} as const satisfies Record<AiRefusal | "busy" | "gone" | "settled", number>;

const refusal = (status: keyof typeof REFUSED) => Response.json({ status }, { status: REFUSED[status] });

// The proxies in front of production may hold back or rewrite a body they think they can cache or compress.
const STREAM_HEADERS = {
    "Cache-Control": "no-store, no-transform",
    "Content-Type": "text/event-stream; charset=utf-8",
};

const KEEPALIVE_MS = 15_000;
const KEEPALIVE = new TextEncoder().encode(": keepalive\n\n");

/** Fills a silence with a comment, which readers skip, so no proxy takes a slow answer for a dead one. */
function keptAlive(response: Response): Response {
    if (response.body === null) {
        return response;
    }
    const reader = response.body.getReader();
    let timer: ReturnType<typeof setInterval> | undefined;
    const body = new ReadableStream<Uint8Array>({
        cancel(reason) {
            clearInterval(timer);
            return reader.cancel(reason);
        },
        async pull(controller) {
            const { done, value } = await reader.read();
            if (done) {
                clearInterval(timer);
                controller.close();
            } else {
                controller.enqueue(value);
            }
        },
        start(controller) {
            timer = setInterval(() => controller.enqueue(KEEPALIVE), KEEPALIVE_MS);
        },
    });
    return new Response(body, response);
}

const TextPart = Schema.Struct({ text: Schema.String, type: Schema.Literal("text") });
const ImagePart = Schema.Struct({
    source: Schema.Struct({ type: Schema.Literal("data"), value: Schema.Uint8ArrayFromBase64 }),
    type: Schema.Literal("image"),
});

const decodeMessage = Schema.decodeUnknownOption(
    Schema.Struct({
        content: Schema.Union([Schema.String, Schema.Array(Schema.Union([TextPart, ImagePart]))]),
        id: Schema.String,
        role: Schema.Literal("user"),
    })
);

/** The message being sent. The rest of the list is the phone's own copy of the chat, which nobody checked. */
const sentMessage = (messages: readonly unknown[]) =>
    decodeMessage(messages.at(-1)).pipe(
        Option.map(({ content, id }) => {
            const parts = Predicate.isString(content) ? [{ text: content, type: "text" as const }] : content;
            const bytes = parts.find((part) => part.type === "image")?.source.value;
            // The decoded bytes may be a view into something larger.
            const image = bytes === undefined ? undefined : new Uint8Array(bytes).buffer;
            const text = parts.flatMap((part) => (part.type === "text" ? [part.text] : [])).join(" ");
            return { id, image, text: text.trim() };
        }),
        Option.getOrNull
    );

const decodeWords = Schema.decodeUnknownOption(SpeakTextInput);
const decodeLook = Schema.decodeUnknownOption(LookInput);
const Take = Schema.Struct({ takeId: Schema.String, takeThreadId: Schema.String });
type Take = typeof Take.Type;
const decodeTake = Schema.decodeUnknownOption(Take);
const decodeReport = Schema.decodeUnknownOption(
    Schema.Struct({ outcomes: Schema.Array(ChangeOutcome).check(Schema.isMaxLength(200)) })
);
const decodeProfile = Schema.decodeUnknownOption(Schema.Struct({ profileId: Schema.NullOr(Schema.String) }));

const answerSchema = closedJsonSchema(OriAnswer);

const ADOPTED_POLL_MS = 120;

const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
        setTimeout(resolve, ms);
    });

interface Asked {
    readonly context: LedgerContext;
    readonly history: OriHistory;
    readonly model: TextModel;
    readonly signal: AbortSignal;
    /** Hears of the answer before the phone does. It is only paid for once it is stored. */
    readonly landed: (proposed: ProposedDraft) => void;
}

const newId = () => SecureRandom.uuidV4Unsafe();

async function* answerWords(asked: Asked & { readonly text: string }): AsyncGenerator<AnswerEvent<OriAnswer>> {
    const { context, history, landed, model, signal, text } = asked;
    const { planned, previous } = history;
    const writer = answerWriter(context, text, history, newId);
    const events = generateObjectStream(model, ModelOutput, {
        messages: turnMessages(previous, text, context, history),
        signal,
        system: VOICE_INSTRUCTIONS,
        timeout: Duration.millis(PARSE_TIMEOUT_MS),
    });
    for await (const event of events) {
        if (event.type === "fields") {
            const delta = writer.write(event);
            if (delta !== "") {
                yield { delta, type: "text" };
            }
        } else {
            const proposed = proposeDraft(event.answer, context, text, previous?.draft, planned);
            landed(proposed);
            yield { answer: writer.finish(proposed), type: "answer" };
        }
    }
}

// The answer a preview of the same words already has, or is about to.
async function* adoptAnswer(
    ctx: ActionCtx,
    asked: Asked,
    turnId: Id<"voiceTurns">
): AsyncGenerator<AnswerEvent<OriAnswer>> {
    const giveUpAt = Date.now() + PARSE_TIMEOUT_MS;
    while (!asked.signal.aborted) {
        // oxlint-disable-next-line no-await-in-loop -- each look waits for the one before it.
        const { failed, proposed } = await ctx.runQuery(internal.voiceEntry.answerOf, { turnId });
        if (proposed !== null) {
            asked.landed(proposed);
            const { finish } = answerWriter(asked.context, "", asked.history, newId);
            yield { answer: finish(proposed), type: "answer" };
            return;
        }
        if (failed || Date.now() > giveUpAt) {
            break;
        }
        // oxlint-disable-next-line no-await-in-loop -- the wait is what paces the polling.
        await sleep(ADOPTED_POLL_MS);
    }
    throw new Error("The preview these words adopted never answered");
}

async function* answerPhoto(
    { context, history, landed, model, signal }: Asked,
    image: ArrayBuffer,
    regionCode: string | undefined
): AsyncGenerator<AnswerEvent<OriAnswer>> {
    const proposed = await runEdge(readSight(model, image, { ...context, regionCode }), { signal });
    if (proposed === null) {
        throw new Error("The photo could not be read");
    }
    landed(proposed);
    yield { answer: answerWriter(context, "", history, newId).finish(proposed), type: "answer" };
}

/** Shows what Ori is on. */
function runSteps(started: OriWorkContent): ChatMiddleware {
    let preparing = false;
    return {
        name: "ori-run",
        onChunk: (ctx, chunk) => {
            if (chunk.type === "TEXT_MESSAGE_START" && !preparing) {
                preparing = true;
                ctx.emitActivity(oriWork, `${ctx.runId}-work`, { stage: "preparing" });
            }
        },
        onStart: (ctx) => {
            ctx.emitActivity(oriWork, `${ctx.runId}-work`, started);
        },
    };
}

/** The preview whose answer the words adopt, if any. */
type Adopts = Id<"voiceTurns"> | null;

/** The chat was deleted on another phone while its message was on the way to the model. */
class ChatDeleted extends Schema.TaggedError<ChatDeleted>()("ChatDeleted", {}) {}

const admitMessage = Effect.fn("OriChat.admitMessage")(function* admitMessage(ctx: ActionCtx, run: Id<"oriChatRuns">) {
    yield* settleAdmission(
        Effect.promise(() => ctx.runMutation(internal.oriChats.admit, { run })).pipe(
            Effect.flatMap((status) => (status === "gone" ? Effect.fail(new ChatDeleted()) : Effect.succeed(status)))
        )
    );
    const adopts: Adopts = null;
    return adopts;
});

/** A spoken take reserved its capture when it opened, and may already have an answer to its last words. */
const admitTake = Effect.fn("OriChat.admitTake")(function* admitTake(
    ctx: ActionCtx,
    run: Id<"oriChatRuns">,
    take: Take,
    { context, said }: { readonly context: string; readonly said: string }
) {
    const digest = yield* sha256Hex(context);
    const spent = yield* Effect.promise(() =>
        ctx.runMutation(internal.oriChats.spendTake, { ...take, context: digest, run, said })
    );
    if (spent === "gone") {
        return yield* new ChatDeleted();
    }
    // A take is spent once. Its words sent again after that pay like typed ones.
    return spent === null ? yield* admitMessage(ctx, run) : spent.adopts;
});

export const postOriChat = Effect.fn("OriChat.post")(
    function* postOriChat(ctx: ActionCtx, request: Request) {
        const startedAt = yield* Clock.currentTimeMillis;
        const userId = yield* optionalBillingId(ctx);
        if (userId === null) {
            return refusal("unauthenticated");
        }
        const body: unknown = yield* Effect.promise(() => request.json().catch(() => null));
        const params = yield* Effect.tryPromise(() => chatParamsFromRequestBody(body)).pipe(Effect.option);
        if (Option.isNone(params)) {
            return refusal("invalid");
        }
        const { forwardedProps, messages, runId, threadId } = params.value;
        // Followed without the message: this request's reply is only known by the id in its header.
        const reader = yield* Effect.try(() => oriStreamLog(ctx, { request, userId })).pipe(Effect.option);
        if (Option.isNone(reader) || resolveResumeRunId(request) !== runId) {
            return refusal("invalid");
        }
        // The phone repeats its whole request to pick up a reply it lost, and that one was accepted already.
        if (reader.value.resumeFrom() !== null) {
            return keptAlive(resumeServerSentEventsResponse({ adapter: reader.value, headers: STREAM_HEADERS }));
        }

        const message = sentMessage(messages);
        const profile = decodeProfile(forwardedProps);
        if (message === null || Option.isNone(profile)) {
            return refusal("invalid");
        }
        const { id: messageId, image, text } = message;
        const question: UIMessage = {
            createdAt: DateTime.toDateUtc(DateTime.makeUnsafe(startedAt)),
            id: messageId,
            // A photo is read and let go. The chat only remembers there was one.
            ...(image !== undefined && { metadata: { ori: { media: ["image"] } } }),
            parts: [{ content: text, type: "text" }],
            role: "user",
        };
        const props = { ...forwardedProps, threadId };
        const input =
            image === undefined
                ? Option.getOrUndefined(decodeWords({ ...props, transcript: text }))
                : Option.getOrUndefined(decodeLook({ ...props, captureId: messageId, image }));
        if (input === undefined || (image === undefined && text === "")) {
            return refusal("invalid");
        }
        const { accounts, categoryTree, currency, language, today } = input;
        const context: LedgerContext = { accounts, categoryTree, currency, language, today };
        const thread = { threadId, userId };
        yield* closeDeadRun(ctx, thread);
        const { profileId } = profile.value;
        const [words] = asAccepted(question);
        if (words === undefined) {
            return refusal("invalid");
        }
        const accepted = yield* Effect.promise(() =>
            ctx.runMutation(internal.oriChats.accept, {
                ...thread,
                ...words,
                messageId,
                profileId,
                runId,
            })
        );
        if (accepted.status !== "accepted") {
            return refusal(accepted.status);
        }
        const { chatId, run } = accepted;
        const chats = oriChats(ctx, userId, accepted);
        const ready = Effect.gen(function* ready() {
            const { outcomes } = Option.getOrElse(decodeReport(forwardedProps), () => ({ outcomes: [] }));
            if (outcomes.length > 0) {
                // First, or the model is asked about changes the person already saved.
                yield* Effect.promise(() => ctx.runMutation(internal.oriChats.recordOutcomes, { ...thread, outcomes }));
            }
            const history = historyOf(yield* Effect.promise(() => chats.stores.messages.loadThread(threadId)));
            const take = image === undefined ? Option.getOrUndefined(decodeTake(forwardedProps)) : undefined;
            const { admitted: adopts, model } = yield* openAiGate(ctx, {
                admit: () =>
                    take === undefined
                        ? admitMessage(ctx, run)
                        : admitTake(ctx, run, take, { context: askedOf(context, history), said: text }),
                args: input,
                route: route({ feature: image === undefined ? "voice_entry" : "receipt_scan" }),
                // Not the chat's: a saved chat would tie these records to the person for as long as it is kept.
                sessionId: newId(),
            });
            return { adopts, history, model };
        });
        const { adopts, history, model } = yield* ready.pipe(
            Effect.onError(() => Effect.promise(() => ctx.runMutation(internal.oriChats.withdraw, { run })))
        );
        const abortController = new AbortController();
        const log = oriStreamLog(ctx, { request, userId, writer: { abortController, chatId } });
        let useful = false;
        const asked: Asked = {
            context,
            history,
            landed: (proposed) => {
                useful = countsAsResult(proposed);
            },
            model,
            signal: abortController.signal,
        };
        const answer = () => {
            if (image !== undefined) {
                return answerPhoto(asked, image, "regionCode" in input ? input.regionCode : undefined);
            }
            return adopts === null ? answerWords({ ...asked, text }) : adoptAnswer(ctx, asked, adopts);
        };
        const watched = async function* watched() {
            for await (const event of answer()) {
                if (event.type === "answer") {
                    chats.answered({ dropped: [...droppedBy(event.answer, history.shown)], useful });
                }
                yield event;
            }
        };
        // The library reports a reply the person stopped as a failed one.
        const failed: typeof quietErrors.logger.error = (what, meta) => {
            if (!abortController.signal.aborted) {
                quietErrors.logger.error(what, meta);
            }
        };
        const stream = chat({
            abortController,
            adapter: new AnswerAdapter(watched),
            debug: { logger: { ...quietErrors.logger, error: failed } },
            messages: [question],
            middleware: [
                withPersistence(chats),
                runSteps({ stage: image === undefined ? "readingWords" : "readingPhoto" }),
            ],
            outputSchema: answerSchema,
            runId,
            stream: true,
            threadId,
        });
        // `request.signal` stays out of the run: it fires when the phone drops off, and the reply has to outlive that.
        const response = toServerSentEventsResponse(onlyStored(stream, chats.stored), {
            abortController,
            durability: {
                adapter: replyLog(log, () => ctx.runMutation(internal.oriChats.end, { run })),
                batchWaitMs: ORI_STREAM_BATCH_WAIT_MS,
            },
            headers: STREAM_HEADERS,
        });
        if (request.signal.aborted) {
            // Nobody is left to pull the body, and the model is only called as it is read.
            yield* Effect.promise(() => response.text());
            return new Response(null, { status: 204 });
        }
        return keptAlive(response);
    },
    Effect.catchTags({
        AiRefused: ({ status }) => Effect.succeed(refusal(status)),
        ChatDeleted: () => Effect.succeed(refusal("gone")),
    })
);

/** Follows a reply that is still being written, or opens a saved chat. Neither needs the AI permission. */
export const getOriChat = Effect.fn("OriChat.get")(function* getOriChat(ctx: ActionCtx, request: Request) {
    const userId = yield* optionalBillingId(ctx);
    if (userId === null) {
        return refusal("unauthenticated");
    }
    const { searchParams } = new URL(request.url);
    if (searchParams.has("runId")) {
        const log = yield* Effect.try(() => oriStreamLog(ctx, { request, userId })).pipe(Effect.option);
        return Option.isNone(log) || log.value.resumeFrom() === null
            ? refusal("invalid")
            : keptAlive(resumeServerSentEventsResponse({ adapter: log.value, headers: STREAM_HEADERS }));
    }
    const chats = oriChats(ctx, userId);
    // Or the phone would be sent to follow it.
    yield* closeDeadRun(ctx, { threadId: searchParams.get("threadId") ?? "", userId });
    return yield* Effect.promise(() => reconstructChat(chats, request));
});

const decodeStop = Schema.decodeUnknownOption(Schema.Struct({ runId: Schema.String }));

/** Ends a reply for good. Leaving the chat only closes the connection. */
export const stopOriChat = Effect.fn("OriChat.stop")(function* stopOriChat(ctx: ActionCtx, request: Request) {
    const userId = yield* optionalBillingId(ctx);
    if (userId === null) {
        return refusal("unauthenticated");
    }
    const stop = decodeStop(yield* Effect.promise(() => request.json().catch(() => null)));
    if (Option.isNone(stop)) {
        return refusal("invalid");
    }
    yield* Effect.promise(() => cancelOriStream(ctx, { runId: stop.value.runId, userId }));
    return new Response(null, { status: 204 });
});
