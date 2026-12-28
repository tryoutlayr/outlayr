import { isRateLimitError } from "@convex-dev/rate-limiter";
import { generateObject } from "@outlayr/ai/generate";
import type { TextModel } from "@outlayr/ai/model";
import { resolveSpeechModel } from "@outlayr/ai/speech";
import { route } from "@outlayr/model-router/route";
import type { UserIdentity } from "convex/server";
import * as Clock from "effect/Clock";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";

import { FunctionImpl, GroupImpl } from "./_generated/server";
import {
    ActionCtx,
    DatabaseReader,
    DatabaseWriter,
    MutationCtx,
    MutationRunner,
    QueryCtx,
    Scheduler,
} from "./_generated/services";
import voiceStreamCreditsTable from "./_generated/tables/voiceStreamCredits";
import voiceTurnsTable from "./_generated/tables/voiceTurns";
import { openAiGate, refuse } from "./lib/aiGate";
import { liveIdentity } from "./lib/auth";
import { admitCapture, takeBurst, newAttempt, settleAttempt } from "./lib/captures";
import { settle } from "./lib/captureUsage";
import { outboundHttp } from "./lib/http";
import { encodePromptData } from "./lib/ledgerPrompt";
import type { LedgerContext } from "./lib/ledgerPrompt";
import { fixedBurst } from "./lib/limits";
import { askedOf } from "./lib/oriHistory";
import type { OriHistory } from "./lib/oriHistory";
import { readSight } from "./lib/oriSight";
import { refsTo } from "./lib/refsTo";
import { sha256Hex } from "./lib/sha256Hex";
import type { ProposedDraft } from "./lib/voiceDraft";
import { clearStreamCredits, deleteThreadBatch, forgetCaptures, MAX_STREAM_CREDITS } from "./lib/voiceThreads";
import { chatHistory } from "./oriStores";
import type { CaptureAttempt } from "./receiptScan.spec";
import { isPro } from "./revenuecat";
import {
    beginTurn,
    checkCaptureId,
    countsAsResult,
    reserveVoice,
    reclaimCredit,
    ENDED_THREAD_GRACE_MS,
    failure,
    listTurns,
    liveCredit,
    nextOrder,
    ModelOutput,
    ownsThread,
    PARSE_TIMEOUT_MS,
    PREVIEW_TIMEOUT_MS,
    partialDraft,
    proposeDraft,
    rateLimiter,
    readTurns,
    rememberCapture,
    reuseCapture,
    THREAD_TTL_MS,
    threadOwner,
    transcribeClip,
    turnMessages,
    VOICE_INSTRUCTIONS,
} from "./voiceEntry";
import spec, { HearInput, LookInput, PreviewTextInput, SpeakTextInput, VoiceEntryInput } from "./voiceEntry.spec";

const refs = refsTo({ voiceEntry: spec });

const isHearInput = Schema.is(HearInput);
const isLookInput = Schema.is(LookInput);
const isPreviewTextInput = Schema.is(PreviewTextInput);
const isVoiceEntryInput = Schema.is(VoiceEntryInput);
const isSpeakTextInput = Schema.is(SpeakTextInput);

const ledgerContext = (args: Pick<LedgerContext, "accounts" | "categoryTree" | "currency" | "language" | "today">) =>
    ({
        accounts: args.accounts,
        categoryTree: args.categoryTree,
        currency: args.currency,
        language: args.language,
        today: args.today,
    }) satisfies LedgerContext;

const DICTATION_INSTRUCTIONS = [
    VOICE_INSTRUCTIONS,
    "In dictation the transcript is one continuous list, including corrections. Return all complete expenses and income in original spoken order. Omit an incomplete trailing item until its amount is clear. A correction replaces its item in place. Never infer an account that was not said for that item.",
    "Include the previous draft or planned items in that list when adding more. Preserve repeated purchases. Use an add plan for multiple entries, never edits to the ledger. For other requests return unsupported.",
].join("\n");

const parseTurn = Effect.fn("VoiceEntry.parseTurn")(function* parseTurn(turn: {
    readonly after: number | undefined;
    readonly captureAttemptId?: string | undefined;
    readonly card: number | undefined;
    readonly context: LedgerContext;
    readonly dictate?: boolean | undefined;
    /** Of the chat these words go to. Left out, the turns of the voice thread are the history. */
    readonly history?: OriHistory | undefined;
    readonly mode: "preview" | "final" | "paid";
    readonly model: TextModel;
    readonly takeId?: string | undefined;
    readonly text: string;
    readonly threadId: string;
}) {
    const { after, card, context, history, mode, model, takeId, text, threadId } = turn;
    const { runMutation } = yield* MutationRunner;
    const begun = yield* runMutation(refs.internal.voiceEntry.beginTurn, {
        after,
        card,
        captureAttemptId: turn.captureAttemptId,
        context: yield* sha256Hex(history ? askedOf(context, history) : encodePromptData(context)),
        inChat: history !== undefined,
        mode,
        said: text,
        takeId,
        threadId,
    });
    if (begun === null) {
        yield* settleAttempt(yield* ActionCtx, turn.captureAttemptId, false);
        return failure("invalid", text);
    }
    const success = { order: begun.order, status: "ok" as const, transcript: text };
    if (begun.reuse) {
        return success;
    }

    const { attempt, turnId } = begun;
    const { asked, planned, previous, unfinished } = history ?? begun;
    // Only the newest draft matters while the preceding write is in flight.
    const partials = yield* Queue.sliding<ProposedDraft | null>(1);
    const writer = yield* Effect.forkChild(
        Effect.gen(function* writePartials() {
            while (true) {
                const partial = yield* Queue.take(partials);
                if (partial === null) {
                    return;
                }
                // Losing a live field is harmless; the finished draft still has to land.
                yield* runMutation(refs.internal.voiceEntry.answerTurn, { attempt, result: { partial }, turnId }).pipe(
                    Effect.catchCause(() => Effect.void)
                );
            }
        })
    );
    const generate = (timeoutMs: number) =>
        generateObject(model, ModelOutput, {
            messages: turnMessages(previous, text, context, { asked, planned, unfinished }),
            onPartial(fields) {
                const draft = partialDraft(fields, context, text, previous?.draft);
                if (draft !== null) {
                    Queue.offerUnsafe(partials, draft);
                }
            },
            system: turn.dictate ? DICTATION_INSTRUCTIONS : VOICE_INSTRUCTIONS,
            timeout: Duration.millis(timeoutMs),
        }).pipe(Effect.option);
    let answered = yield* generate(mode === "preview" ? PREVIEW_TIMEOUT_MS : PARSE_TIMEOUT_MS);
    if (mode === "preview" && Option.isNone(answered)) {
        const failed = { attempt, preview: true, result: { failed: true as const }, turnId };
        if ((yield* runMutation(refs.internal.voiceEntry.answerTurn, failed)).retry) {
            answered = yield* generate(PARSE_TIMEOUT_MS);
        }
    }
    yield* Queue.offer(partials, null);
    yield* Fiber.join(writer);
    const result = Option.isNone(answered)
        ? { failed: true as const }
        : { proposed: proposeDraft(answered.value, context, text, previous?.draft, planned) };
    yield* runMutation(refs.internal.voiceEntry.answerTurn, { attempt, result, turnId });
    return Option.isNone(answered) ? failure("providerError", text) : success;
});

const threadAllowed = Effect.fn("VoiceEntry.threadAllowed")(function* threadAllowed(
    identity: UserIdentity,
    pro: boolean
) {
    const ctx = yield* MutationCtx;
    const perUser = yield* Effect.promise(() =>
        rateLimiter.limit(ctx, "voiceThreadPerUser", {
            config: fixedBurst("voiceThread", pro),
            key: identity.tokenIdentifier,
        })
    );
    return perUser.ok && (yield* Effect.promise(() => rateLimiter.limit(ctx, "voiceThreadGlobal"))).ok;
});

const createThread = Effect.fn("VoiceEntry.createThread")(function* createThread(identity: UserIdentity) {
    const ctx = yield* MutationCtx;
    const threadId = yield* Effect.promise(() => ctx.db.insert("voiceThreads", { userId: identity.tokenIdentifier }));
    const scheduler = yield* Scheduler;
    yield* scheduler.runAfter(Duration.millis(THREAD_TTL_MS), refs.internal.voiceEntry.expireThread, { threadId });
    return threadId;
});

const startThread = FunctionImpl.make(
    spec,
    "startThread",
    Effect.fn("VoiceEntry.startThread")(function* startThread() {
        const identity = yield* liveIdentity(yield* MutationCtx);
        if (identity === null) {
            return { status: "unauthenticated" as const, threadId: null };
        }
        const pro = yield* isPro(yield* MutationCtx, identity.subject);
        if (!(yield* threadAllowed(identity, pro))) {
            return { status: "rateLimited" as const, threadId: null };
        }
        return { status: "ok" as const, threadId: yield* createThread(identity) };
    }, Effect.orDie)
);

const expireThread = FunctionImpl.make(
    spec,
    "expireThread",
    Effect.fn("VoiceEntry.expireThread")(function* expireThread({ idleLimitMs = THREAD_TTL_MS, threadId }) {
        const ctx = yield* MutationCtx;
        const scheduler = yield* Scheduler;
        const id = ctx.db.normalizeId("voiceThreads", threadId);
        const thread = id === null ? null : yield* Effect.promise(() => ctx.db.get(id));
        if (thread === null) {
            yield* clearStreamCredits(ctx.db, threadId);
            return null;
        }
        const latest = yield* Effect.promise(() =>
            ctx.db
                .query("voiceTurns")
                .withIndex("by_threadId_and_order", (q) => q.eq("threadId", thread._id))
                .order("desc")
                .first()
        );
        const idleFor = (yield* Clock.currentTimeMillis) - (latest?._creationTime ?? thread._creationTime);
        if (idleFor < idleLimitMs) {
            yield* scheduler.runAfter(Duration.millis(idleLimitMs - idleFor), refs.internal.voiceEntry.expireThread, {
                idleLimitMs,
                threadId,
            });
            return null;
        }
        if (!(yield* deleteThreadBatch(ctx.db, thread._id))) {
            yield* scheduler.runAfter(Duration.zero, refs.internal.voiceEntry.expireThread, {
                idleLimitMs: 0,
                threadId,
            });
        }
        return null;
    }, Effect.orDie)
);

const endThread = FunctionImpl.make(
    spec,
    "endThread",
    Effect.fn("VoiceEntry.endThread")(function* endThread({ threadId }) {
        const ctx = yield* MutationCtx;
        if ((yield* ownsThread(ctx, threadId)) === null) {
            return null;
        }
        const scheduler = yield* Scheduler;
        yield* scheduler.runAfter(Duration.millis(ENDED_THREAD_GRACE_MS), refs.internal.voiceEntry.expireThread, {
            idleLimitMs: ENDED_THREAD_GRACE_MS,
            threadId,
        });
        return null;
    }, Effect.orDie)
);

// A name limits retries and previews even on Pro. The monthly ledger groups attempts by that guard's ID.
const admitVoiceCapture = Effect.fn("VoiceEntry.admitVoiceCapture")(function* admitVoiceCapture(
    identity: UserIdentity,
    attempt: CaptureAttempt,
    dictate = false
) {
    const ctx = yield* MutationCtx;
    const { captureId, attemptId } = attempt;
    const userId = identity.tokenIdentifier;
    // A burst refusal must not consume one of the dictation's remaining takes.
    if (dictate && !(yield* takeBurst(ctx, identity, "voiceEntry")).ok) {
        return { status: "rateLimited" } as const;
    }
    const reuse = captureId === undefined ? "new" : yield* reuseCapture(ctx.db, userId, captureId, dictate);
    if (
        reuse === "rateLimited" ||
        (!dictate && reuse === "new" && !(yield* takeBurst(ctx, identity, "voiceEntry")).ok)
    ) {
        return { status: "rateLimited" } as const;
    }
    const created =
        reuse === "new" && captureId !== undefined
            ? yield* rememberCapture(ctx.db, userId, captureId, dictate)
            : undefined;
    const slot = { attemptId, captureId: reuse === "new" ? created : reuse };
    const status = yield* admitCapture(
        ctx,
        identity,
        Effect.promise(() => rateLimiter.limit(ctx, "voiceEntryGlobal")),
        slot
    );
    if (created) {
        if (status === "ok") {
            const scheduler = yield* Scheduler;
            yield* scheduler.runAfter(Duration.millis(THREAD_TTL_MS), refs.internal.voiceEntry.expireCapture, {
                captureId: created,
            });
        } else {
            yield* Effect.promise(() => ctx.db.delete(created));
        }
    }
    return { status, slot };
});

const admit = FunctionImpl.make(
    spec,
    "admit",
    Effect.fn("VoiceEntry.admit")(function* admit({ dictate, ...attempt }) {
        const identity = yield* liveIdentity(yield* MutationCtx);
        if (identity === null) {
            return "notEntitled" as const;
        }
        return (yield* admitVoiceCapture(identity, attempt, dictate)).status;
    }, Effect.orDie)
);

const expireCapture = FunctionImpl.make(
    spec,
    "expireCapture",
    Effect.fn("VoiceEntry.expireCapture")(function* expireCapture({ captureId }) {
        const { db } = yield* MutationCtx;
        if ((yield* Effect.promise(() => db.get(captureId))) !== null) {
            yield* Effect.promise(() => db.delete(captureId));
        }
        return null;
    }, Effect.orDie)
);

const releaseStream = Effect.fn("VoiceEntry.releaseStream")(function* releaseStream(threadId: string, takeId?: string) {
    const { runMutation } = yield* MutationRunner;
    yield* runMutation(refs.internal.voiceEntry.spendStream, { releaseOnly: true, takeId, threadId });
});

const speak = FunctionImpl.make(
    spec,
    "speak",
    Effect.fn("VoiceEntry.speak")(
        function* speak(args) {
            const ctx = yield* ActionCtx;
            const {
                admitted: { speech, attemptId },
                model,
            } = yield* openAiGate(ctx, {
                admit: Effect.fn("VoiceEntry.speakRungs")(function* speakRungs() {
                    const resolved = yield* resolveSpeechModel();
                    if (Option.isNone(resolved)) {
                        return yield* refuse("notConfigured");
                    }
                    if (!isVoiceEntryInput(args)) {
                        return yield* refuse("invalid");
                    }
                    const { runMutation } = yield* MutationRunner;
                    if (args.takeId !== undefined) {
                        const spent = yield* runMutation(refs.internal.voiceEntry.spendStream, {
                            takeId: args.takeId,
                            threadId: args.threadId,
                        });
                        if (!spent) {
                            return yield* refuse("invalid");
                        }
                        return { speech: resolved.value, attemptId: spent.attemptId };
                    }
                    if ((yield* ownsThread(ctx, args.threadId)) === null) {
                        return yield* refuse("invalid");
                    }
                    const attempt = newAttempt(args.captureId);
                    yield* reserveVoice(attempt, args.dictate);
                    return { speech: resolved.value, attemptId: attempt.attemptId };
                }),
                args,
                route: route({ feature: "voice_entry" }),
                sessionId: args.threadId,
            }).pipe(Effect.tapError(() => (args.takeId ? releaseStream(args.threadId, args.takeId) : Effect.void)));
            const heard = yield* transcribeClip(speech, args.audio, args.language);
            if ("error" in heard) {
                yield* settleAttempt(ctx, attemptId, false);
                return failure(heard.error === "empty" ? "unclear" : "providerError");
            }

            return yield* parseTurn({
                captureAttemptId: attemptId,
                after: args.after,
                card: args.card,
                context: ledgerContext(args),
                dictate: args.dictate,
                mode: "paid",
                model,
                takeId: args.takeId,
                text: heard.text,
                threadId: args.threadId,
            });
        },
        Effect.catchTags({ AiRefused: ({ status }) => Effect.succeed(failure(status)) }),
        Effect.orDie
    )
);

const issueCredit = Effect.fn("VoiceEntry.issueCredit")(function* issueCredit(
    threadId: string,
    slot: CaptureAttempt,
    dictation?: string
) {
    const reader = yield* DatabaseReader;
    const writer = yield* DatabaseWriter;
    const now = yield* Clock.currentTimeMillis;
    const credits = yield* reader
        .table(voiceStreamCreditsTable)
        .index("by_threadId", (q) => q.eq("threadId", threadId))
        .take(MAX_STREAM_CREDITS);
    const overflow = credits.length + 1 - MAX_STREAM_CREDITS;
    for (const [at, credit] of credits.entries()) {
        if (at < overflow || now - credit._creationTime >= THREAD_TTL_MS) {
            yield* writer.table(voiceStreamCreditsTable).delete(credit._id);
        }
    }
    return yield* writer.table(voiceStreamCreditsTable).insert({ threadId, dictation, ...slot });
});

const spendStream = FunctionImpl.make(
    spec,
    "spendStream",
    Effect.fn("VoiceEntry.spendStream")(function* spendStream({ releaseOnly, takeId, threadId }) {
        const ctx = yield* MutationCtx;
        if ((yield* ownsThread(ctx, threadId)) === null) {
            return null;
        }
        const credit = yield* liveCredit(ctx.db, threadId, takeId);
        if (credit === null) {
            return null;
        }
        if (releaseOnly) {
            if (credit.attemptId) {
                const now = yield* Clock.currentTimeMillis;
                const { attemptId } = credit;
                yield* Effect.promise(() => settle(ctx, attemptId, false, now));
                yield* Effect.promise(() => ctx.db.patch(credit._id, { retry: true }));
            }
        } else {
            if (!(yield* reclaimCredit(ctx, credit))) {
                return null;
            }
            yield* Effect.promise(() => ctx.db.delete(credit._id));
        }
        return { attemptId: credit.attemptId };
    }, Effect.orDie)
);

const admitStream = FunctionImpl.make(
    spec,
    "admitStream",
    Effect.fn("VoiceEntry.admitStream")(function* admitStream({ captureId, dictate, realtime, threadId }) {
        const ctx = yield* MutationCtx;
        const identity = yield* liveIdentity(ctx);
        if (identity === null) {
            return { status: "unauthenticated" as const };
        }
        if (threadId !== undefined && (yield* threadOwner(ctx.db, threadId)) !== identity.tokenIdentifier) {
            return { status: "invalid" as const };
        }
        if (threadId === undefined && !(yield* threadAllowed(identity, yield* isPro(ctx, identity.subject)))) {
            return { status: "rateLimited" as const };
        }
        const admitted = realtime ? yield* admitVoiceCapture(identity, newAttempt(captureId), dictate) : null;
        if (admitted && admitted.status !== "ok") {
            return { status: admitted.status } as const;
        }
        const id = threadId ?? (yield* createThread(identity));
        const takeId = admitted?.slot ? yield* issueCredit(id, admitted.slot, dictate ? captureId : undefined) : null;
        return { status: "ok" as const, takeId, threadId: id };
    }, Effect.orDie)
);

const openStream = FunctionImpl.make(
    spec,
    "openStream",
    Effect.fn("VoiceEntry.openStream")(
        function* openStream(args) {
            const ctx = yield* ActionCtx;
            const { admitted: realtime } = yield* openAiGate(ctx, {
                admit: Effect.fn("VoiceEntry.openStreamRungs")(function* openStreamRungs() {
                    yield* checkCaptureId(args.captureId);
                    const speech = yield* resolveSpeechModel();
                    return Option.isNone(speech) ? yield* refuse("notConfigured") : speech.value.realtime;
                }),
                args,
                route: route({ feature: "voice_entry" }),
                sessionId: args.threadId,
            });
            const { runMutation } = yield* MutationRunner;
            // Before the token, so a caller out of captures cannot keep asking the provider for tokens.
            const admitted = yield* runMutation(refs.internal.voiceEntry.admitStream, {
                captureId: args.captureId,
                dictate: args.dictate,
                realtime: Option.isSome(realtime),
                threadId: args.threadId,
            }).pipe(
                // A global refusal throws to roll back the free allowance in the same transaction.
                Effect.catchDefect((cause) => (isRateLimitError(cause) ? refuse("rateLimited") : Effect.die(cause))),
                Effect.flatMap((result) => (result.status === "ok" ? Effect.succeed(result) : refuse(result.status)))
            );
            const session = Option.isNone(realtime)
                ? { kind: "clip" as const }
                : yield* realtime.value.pipe(
                      Effect.provide(outboundHttp),
                      Effect.catchTags({ ModelCallError: () => Effect.succeed(null) })
                  );
            if (session === null && admitted.takeId) {
                yield* releaseStream(admitted.threadId, admitted.takeId);
            }
            return {
                ...admitted,
                session,
                status: session === null ? ("providerError" as const) : admitted.status,
                token: session?.kind === "elevenlabs" ? session.token : null,
            };
        },
        Effect.catchTags({ AiRefused: ({ status }) => Effect.succeed({ session: null, status, token: null }) }),
        Effect.orDie
    )
);

const textTurn = Effect.fn("VoiceEntry.textTurn")(
    function* textTurn(args: typeof SpeakTextInput.Type, mode: "preview" | "final", history?: OriHistory) {
        const ctx = yield* ActionCtx;
        // Words without a take pay with the capture they name: typed ones, or a take sent again.
        const named = args.takeId === undefined && args.captureId !== undefined ? newAttempt(args.captureId) : null;
        const { model } = yield* openAiGate(ctx, {
            admit: Effect.fn("VoiceEntry.textTurnRungs")(function* textTurnRungs() {
                if (!(mode === "preview" ? isPreviewTextInput(args) : isSpeakTextInput(args))) {
                    return yield* refuse("invalid");
                }
                if (named && args.transcript.trim() !== "") {
                    if ((yield* ownsThread(ctx, args.threadId)) === null) {
                        return yield* refuse("invalid");
                    }
                    yield* reserveVoice(named, args.dictate);
                }
            }),
            args,
            route: route({ feature: "voice_entry" }),
            sessionId: args.threadId,
        }).pipe(
            Effect.tapError(() =>
                mode === "final" && !named ? releaseStream(args.threadId, args.takeId) : Effect.void
            )
        );
        const text = args.transcript.trim();
        if (text.length === 0) {
            if (mode === "final" && !named) {
                yield* releaseStream(args.threadId, args.takeId);
            }
            return failure((yield* ownsThread(ctx, args.threadId)) === null ? "invalid" : "unclear");
        }
        return yield* parseTurn({
            captureAttemptId: named?.attemptId,
            after: args.after,
            card: args.card,
            context: ledgerContext(args),
            dictate: args.dictate,
            history,
            mode: named ? "paid" : mode,
            model,
            takeId: args.takeId,
            text,
            threadId: args.threadId,
        });
    },
    Effect.catchTags({ AiRefused: ({ status }) => Effect.succeed(failure(status)) }),
    Effect.orDie
);

const hear = FunctionImpl.make(
    spec,
    "hear",
    Effect.fn("VoiceEntry.hear")(
        function* hear(args) {
            const ctx = yield* ActionCtx;
            const attempt = newAttempt(args.captureId);
            const { admitted: speech } = yield* openAiGate(ctx, {
                admit: Effect.fn("VoiceEntry.hearRungs")(function* hearRungs() {
                    const resolved = yield* resolveSpeechModel();
                    if (Option.isNone(resolved)) {
                        return yield* refuse("notConfigured");
                    }
                    if (!isHearInput(args)) {
                        return yield* refuse("invalid");
                    }
                    yield* reserveVoice(attempt);
                    return resolved.value;
                }),
                args,
                route: route({ feature: "voice_entry" }),
            });
            const heard = yield* transcribeClip(speech, args.audio, args.language);
            // The words pay when they are sent, under the same name. Someone can still take them back.
            yield* settleAttempt(ctx, attempt.attemptId, false);
            return "error" in heard
                ? {
                      status: heard.error === "empty" ? ("unclear" as const) : ("providerError" as const),
                      transcript: null,
                  }
                : { status: "ok" as const, transcript: heard.text };
        },
        Effect.catchTags({ AiRefused: ({ status }) => Effect.succeed({ status, transcript: null }) }),
        Effect.orDie
    )
);

const speakText = FunctionImpl.make(spec, "speakText", (args) => textTurn(args, "final"));
const previewText = FunctionImpl.make(
    spec,
    "previewText",
    Effect.fn("VoiceEntry.previewText")(function* previewText({ chatId, ...args }) {
        const history = chatId === undefined ? undefined : yield* chatHistory(yield* ActionCtx, chatId);
        return yield* textTurn(args, "preview", history);
    }, Effect.orDie)
);

const landSight = FunctionImpl.make(
    spec,
    "landSight",
    Effect.fn("VoiceEntry.landSight")(function* landSight({ attemptId, proposed, threadId }) {
        const ctx = yield* MutationCtx;
        const id = ctx.db.normalizeId("voiceThreads", threadId);
        const now = yield* Clock.currentTimeMillis;
        if (id === null || (yield* ownsThread(ctx, threadId)) === null) {
            yield* Effect.promise(() => settle(ctx, attemptId, false, now));
            return null;
        }
        yield* Effect.promise(() => settle(ctx, attemptId, countsAsResult(proposed), now));
        const writer = yield* DatabaseWriter;
        const order = yield* nextOrder(ctx.db, id);
        yield* writer.table(voiceTurnsTable).insert({ order, proposed, said: "", threadId: id });
        return order;
    }, Effect.orDie)
);

const look = FunctionImpl.make(
    spec,
    "look",
    Effect.fn("VoiceEntry.look")(
        function* look(args) {
            const attempt = newAttempt(args.captureId);
            const ctx = yield* ActionCtx;
            const { model } = yield* openAiGate(ctx, {
                admit: Effect.fn("VoiceEntry.lookRungs")(function* lookRungs() {
                    if (!isLookInput(args) || (yield* ownsThread(ctx, args.threadId)) === null) {
                        return yield* refuse("invalid");
                    }
                    yield* reserveVoice(attempt);
                }),
                args,
                route: route({ feature: "receipt_scan" }),
                sessionId: args.threadId,
            });
            const proposed = yield* readSight(model, args.image, {
                ...ledgerContext(args),
                regionCode: args.regionCode,
            });
            if (proposed === null) {
                yield* settleAttempt(ctx, attempt.attemptId, false);
                return failure("providerError");
            }
            const { runMutation } = yield* MutationRunner;
            const order = yield* runMutation(refs.internal.voiceEntry.landSight, {
                attemptId: attempt.attemptId,
                proposed,
                threadId: args.threadId,
            });
            return order === null ? failure("invalid") : { order, status: "ok" as const, transcript: "" };
        },
        Effect.catchTags({ AiRefused: ({ status }) => Effect.succeed(failure(status)) }),
        Effect.orDie
    )
);

const turns = FunctionImpl.make(
    spec,
    "turns",
    Effect.fn("VoiceEntry.turns")(function* turns({ threadId }) {
        return yield* readTurns(yield* QueryCtx, threadId);
    }, Effect.orDie)
);

const threadOwnerQuery = FunctionImpl.make(
    spec,
    "threadOwner",
    Effect.fn("VoiceEntry.threadOwnerQuery")(function* threadOwnerQuery({ threadId }) {
        return yield* threadOwner((yield* QueryCtx).db, threadId);
    }, Effect.orDie)
);

const beginTurnMutation = FunctionImpl.make(
    spec,
    "beginTurn",
    Effect.fn("VoiceEntry.beginTurnMutation")(function* beginTurnMutation(turn) {
        return yield* beginTurn(yield* MutationCtx, turn);
    }, Effect.orDie)
);

const answerTurn = FunctionImpl.make(
    spec,
    "answerTurn",
    Effect.fn("VoiceEntry.answerTurn")(function* answerTurn({ attempt, preview, result, turnId }) {
        const ctx = yield* MutationCtx;
        const { db } = ctx;
        const turn = yield* Effect.promise(() => db.get(turnId));
        if (turn?.attempt === attempt && !turn.proposed && !turn.failed) {
            // The final words already took this preview over, so its failure is not theirs yet.
            if (preview && "failed" in result && !turn.provisional) {
                return { retry: true };
            }
            const { captureAttemptId } = turn;
            const confirmed = "proposed" in result && countsAsResult(result.proposed);
            // A readable preview counts once. A miss can still become a result on the final turn.
            if (captureAttemptId && (confirmed || (!turn.provisional && !("partial" in result)))) {
                const now = yield* Clock.currentTimeMillis;
                yield* Effect.promise(() => settle(ctx, captureAttemptId, confirmed, now));
            }
            const patch = "partial" in result ? result : { ...result, partial: undefined };
            yield* (yield* DatabaseWriter).table(voiceTurnsTable).patch(turnId, patch);
        }
        return { retry: false };
    }, Effect.orDie)
);

const answerOf = FunctionImpl.make(
    spec,
    "answerOf",
    Effect.fn("VoiceEntry.answerOf")(function* answerOf({ turnId }) {
        const { db } = yield* QueryCtx;
        const turn = yield* Effect.promise(() => db.get(turnId));
        return { failed: turn === null || turn.failed === true, proposed: turn?.proposed ?? null };
    }, Effect.orDie)
);

const forgetUser = FunctionImpl.make(
    spec,
    "forgetUser",
    Effect.fn("VoiceEntry.forgetUser")(function* forgetUser({ userId }) {
        const ctx = yield* MutationCtx;
        const drained = yield* forgetCaptures(ctx.db, userId);
        const thread = yield* Effect.promise(() =>
            ctx.db
                .query("voiceThreads")
                .withIndex("by_userId", (q) => q.eq("userId", userId))
                .first()
        );
        if (thread === null && drained) {
            return null;
        }
        if (thread !== null) {
            yield* deleteThreadBatch(ctx.db, thread._id);
        }
        const scheduler = yield* Scheduler;
        yield* scheduler.runAfter(Duration.zero, refs.internal.voiceEntry.forgetUser, { userId });
        return null;
    }, Effect.orDie)
);

export default GroupImpl.make(spec).pipe(
    Layer.provide(startThread),
    Layer.provide(expireThread),
    Layer.provide(FunctionImpl.make(spec, "listTurns", listTurns)),
    Layer.provide(endThread),
    Layer.provide(admit),
    Layer.provide(expireCapture),
    Layer.provide(speak),
    Layer.provide(admitStream),
    Layer.provide(openStream),
    Layer.provide(previewText),
    Layer.provide(speakText),
    Layer.provide(Layer.mergeAll(look, landSight, hear, answerOf)),
    Layer.provide(spendStream),
    Layer.provide(turns),
    Layer.provide(threadOwnerQuery),
    Layer.provide(beginTurnMutation),
    Layer.provide(answerTurn),
    Layer.provide(forgetUser),
    GroupImpl.finalize
);
