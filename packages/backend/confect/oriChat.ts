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
    RUN_CANCEL_REASON,
    toServerSentEventsResponse,
} from "@tanstack/ai";
import type { ChatMiddleware } from "@tanstack/ai";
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
import { openAiGate, refuse } from "./lib/aiGate";
import type { AiRefusal } from "./lib/aiGate";
import { optionalBillingId } from "./lib/auth";
import { newAttempt, settleAdmission, settleAttempt } from "./lib/captures";
import type { LedgerContext } from "./lib/ledgerPrompt";
import { answerWriter } from "./lib/oriAnswer";
import { replyLog, settledOnce } from "./lib/oriCapture";
import { droppedBy } from "./lib/oriChanges";
import { askedOf, historyOf } from "./lib/oriHistory";
import type { OriHistory } from "./lib/oriHistory";
import { OriAnswer, oriWork } from "./lib/oriMessage";
import type { OriWorkContent } from "./lib/oriMessage";
import { readSight } from "./lib/oriSight";
import { runEdge } from "./lib/runEdge";
import { sha256Hex } from "./lib/sha256Hex";
import type { ProposedDraft } from "./lib/voiceDraft";
import { liveRun, oriChats } from "./oriStores";
import { cancelOriStream, ORI_STREAM_BATCH_WAIT_MS, oriStreamLog } from "./oriStreamLog.adapter";
import type { CaptureAttempt } from "./receiptScan.spec";
import { ChangeOutcome } from "./tables/oriChatChanges";
import {
    checkCaptureId,
    countsAsResult,
    ModelOutput,
    ownsThread,
    PARSE_TIMEOUT_MS,
    proposeDraft,
    turnMessages,
    VOICE_INSTRUCTIONS,
} from "./voiceEntry";
import { LookInput, SpeakTextInput } from "./voiceEntry.spec";

const REFUSED = {
    // Another phone's message is being answered in this chat. The one that was refused can be sent again after it.
    busy: 409,
    invalid: 400,
    notConfigured: 503,
    notEntitled: 402,
    rateLimited: 429,
    unauthenticated: 401,
} as const satisfies Record<AiRefusal | "busy", number>;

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
    /** Runs once the answer is known and before the phone sees it. */
    readonly land: (proposed: ProposedDraft) => Promise<void>;
}

const newId = () => SecureRandom.uuidV4Unsafe();

async function* answerWords(asked: Asked & { readonly text: string }): AsyncGenerator<AnswerEvent<OriAnswer>> {
    const { context, history, land, model, signal, text } = asked;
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
            await land(proposed);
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
    { context, history, land, model, signal }: Asked,
    image: ArrayBuffer,
    regionCode: string | undefined
): AsyncGenerator<AnswerEvent<OriAnswer>> {
    const proposed = await runEdge(readSight(model, image, { ...context, regionCode }), { signal });
    if (proposed === null) {
        throw new Error("The photo could not be read");
    }
    await land(proposed);
    yield { answer: answerWriter(context, "", history, newId).finish(proposed), type: "answer" };
}

interface RunSteps {
    readonly aborted: () => Promise<void>;
    readonly giveBack: () => Promise<void>;
    readonly started: OriWorkContent;
    /** Once the answer is stored. */
    readonly stored: () => Promise<void>;
}

/** Shows what Ori is on, and gives the capture back when no answer comes. */
function runSteps({ aborted, giveBack, started, stored }: RunSteps): ChatMiddleware {
    let preparing = false;
    return {
        name: "ori-run",
        onAbort: aborted,
        onChunk: (ctx, chunk) => {
            if (chunk.type === "TEXT_MESSAGE_START" && !preparing) {
                preparing = true;
                ctx.emitActivity(oriWork, `${ctx.runId}-work`, { stage: "preparing" });
            }
        },
        onError: giveBack,
        onFinish: stored,
        onStart: (ctx) => {
            ctx.emitActivity(oriWork, `${ctx.runId}-work`, started);
        },
    };
}

/** What a capture that was let in owes: nothing when no answer comes, one when the answer is of use. */
interface Admitted {
    readonly adopts?: Id<"voiceTurns"> | undefined;
    readonly giveBack: () => Promise<void>;
    readonly land: (proposed: ProposedDraft) => Promise<void>;
}

const admitNamed = Effect.fn("OriChat.admitNamed")(function* admitNamed(ctx: ActionCtx, attempt: CaptureAttempt) {
    yield* checkCaptureId(attempt.captureId);
    yield* settleAdmission(Effect.promise(() => ctx.runMutation(internal.voiceEntry.admit, attempt)));
    const settle = async (confirmed: boolean) => {
        await runEdge(settleAttempt(ctx, attempt.attemptId, confirmed));
    };
    const admitted: Admitted = {
        giveBack: () => settle(false),
        land: (proposed) => settle(countsAsResult(proposed)),
    };
    return admitted;
});

/** A spoken take reserved its capture when it opened, and may already have an answer to its last words. */
const admitTake = Effect.fn("OriChat.admitTake")(function* admitTake(
    ctx: ActionCtx,
    { takeId, takeThreadId: threadId }: Take,
    said: string,
    context: string
) {
    if ((yield* ownsThread(ctx, threadId)) === null) {
        return yield* refuse("invalid");
    }
    const digest = yield* sha256Hex(context);
    const begun = yield* Effect.promise(() =>
        ctx.runMutation(internal.voiceEntry.beginTurn, { context: digest, mode: "final", said, takeId, threadId })
    );
    if (begun === null) {
        return yield* refuse("invalid");
    }
    const { attempt, reuse, turnId } = begun;
    const answer = async (result: { failed: true } | { proposed: ProposedDraft }) => {
        await ctx.runMutation(internal.voiceEntry.answerTurn, { attempt, result, turnId });
    };
    const admitted: Admitted = {
        adopts: reuse ? turnId : undefined,
        giveBack: () => answer({ failed: true }),
        land: (proposed) => answer({ proposed }),
    };
    return admitted;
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
        const abortController = new AbortController();
        const log = yield* Effect.try(() =>
            oriStreamLog(ctx, { request, userId, writer: { abortController, threadId } })
        ).pipe(
            Effect.mapError(() => null),
            Effect.option
        );
        if (Option.isNone(log)) {
            return refusal("invalid");
        }
        // The phone repeats its whole request to pick up a reply it lost, and that one was admitted already.
        if (log.value.resumeFrom() !== null) {
            return keptAlive(resumeServerSentEventsResponse({ adapter: log.value, headers: STREAM_HEADERS }));
        }

        const message = sentMessage(messages);
        if (message === null) {
            return refusal("invalid");
        }
        const { id, image, text } = message;
        const props = { captureId: runId, ...forwardedProps, threadId };
        const input =
            image === undefined
                ? Option.getOrUndefined(decodeWords({ ...props, transcript: text }))
                : Option.getOrUndefined(decodeLook({ ...props, image }));
        if (input === undefined || (image === undefined && text === "")) {
            return refusal("invalid");
        }
        const { accounts, captureId, categoryTree, currency, language, today } = input;
        const context: LedgerContext = { accounts, categoryTree, currency, language, today };
        const chats = oriChats(ctx, userId);
        if ((yield* liveRun(ctx, chats.stores, { threadId, userId })) !== null) {
            return refusal("busy");
        }
        const recordOutcomes = (outcomes: readonly (typeof ChangeOutcome.Type)[]) =>
            ctx.runMutation(internal.oriChats.recordOutcomes, { outcomes, threadId, userId });
        const { outcomes: reported } = Option.getOrElse(decodeReport(forwardedProps), () => ({ outcomes: [] }));
        if (reported.length > 0) {
            // First, or the model is asked about changes the person already saved.
            yield* Effect.promise(() => recordOutcomes(reported));
        }
        const history = historyOf(yield* Effect.promise(() => chats.stores.messages.loadThread(threadId)));
        const take = image === undefined ? Option.getOrUndefined(decodeTake(forwardedProps)) : undefined;
        const { admitted, model } = yield* openAiGate(ctx, {
            admit: () =>
                take === undefined
                    ? admitNamed(ctx, newAttempt(captureId))
                    : admitTake(ctx, take, text, askedOf(context, history)),
            args: input,
            route: route({ feature: image === undefined ? "voice_entry" : "receipt_scan" }),
            // Not the chat's: a saved chat would tie these records to the person for as long as it is kept.
            sessionId: newId(),
        });
        const { adopts } = admitted;
        const { giveBack, land } = settledOnce(admitted);
        const wasStopped = () => ctx.runMutation(internal.oriChats.noteStop, { messageId: id, runId, userId });
        const asked: Asked = {
            context,
            history,
            land: async (proposed) => {
                // A stop the log has not noticed yet: an answer stored now would come back once the chat is reopened.
                if (await wasStopped()) {
                    abortController.abort(RUN_CANCEL_REASON);
                    abortController.signal.throwIfAborted();
                }
                await land(proposed);
            },
            model,
            signal: abortController.signal,
        };
        const answer = () => {
            if (image !== undefined) {
                return answerPhoto(asked, image, "regionCode" in input ? input.regionCode : undefined);
            }
            return adopts === undefined ? answerWords({ ...asked, text }) : adoptAnswer(ctx, asked, adopts);
        };
        let dropped: readonly string[] = [];
        const watched = async function* watched() {
            for await (const event of answer()) {
                if (event.type === "answer") {
                    dropped = droppedBy(event.answer, history.shown);
                }
                yield event;
            }
        };
        const stream = chat({
            abortController,
            adapter: new AnswerAdapter(watched),
            debug: quietErrors,
            messages: [
                {
                    createdAt: DateTime.toDateUtc(DateTime.makeUnsafe(startedAt)),
                    id,
                    // A photo is read and let go. The chat only remembers there was one.
                    ...(image !== undefined && { metadata: { ori: { media: ["image"] } } }),
                    parts: [{ content: text, type: "text" }],
                    role: "user",
                },
            ],
            middleware: [
                withPersistence(chats),
                runSteps({
                    aborted: async () => {
                        try {
                            await wasStopped();
                        } finally {
                            await giveBack();
                        }
                    },
                    giveBack,
                    started: { stage: image === undefined ? "readingWords" : "readingPhoto" },
                    stored: async () => {
                        if (dropped.length > 0) {
                            await recordOutcomes(dropped.map((changeId) => ({ changeId, outcome: "dropped" })));
                        }
                    },
                }),
            ],
            outputSchema: answerSchema,
            runId,
            stream: true,
            threadId,
        });
        // `request.signal` stays out of the run: it fires when the phone drops off, and the reply has to outlive that.
        const response = toServerSentEventsResponse(stream, {
            abortController,
            durability: { adapter: replyLog(log.value, giveBack), batchWaitMs: ORI_STREAM_BATCH_WAIT_MS },
            headers: STREAM_HEADERS,
        });
        if (request.signal.aborted) {
            // Nobody is left to pull the body, and the model is only called as it is read.
            yield* Effect.promise(() => response.text());
            return new Response(null, { status: 204 });
        }
        return keptAlive(response);
    },
    Effect.catchTags({ AiRefused: ({ status }) => Effect.succeed(refusal(status)) })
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
    // Closes the run of a reply that died, or the phone would be sent to follow it.
    yield* liveRun(ctx, chats.stores, { threadId: searchParams.get("threadId") ?? "", userId });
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
