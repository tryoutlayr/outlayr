import { FunctionSpec, GroupSpec } from "@confect/core";
import * as Schema from "effect/Schema";

import { Id } from "./_generated/id";
import {
    AudioClip,
    CurrencyCode,
    IsoDay,
    JpegImage,
    LanguageTag,
    RegionCode,
    withinNameBudget,
} from "./lib/captureArgs";
import { PlanStep, ProposedDraft, VoiceDraft } from "./lib/voiceDraft";
import { VoiceQuestion } from "./lib/voiceQuestion";
import { CaptureAdmission, CaptureAttempt } from "./receiptScan.spec";
import type { listTurns } from "./voiceEntry";

export const SpeakStatus = Schema.Literals([
    "ok",
    "unauthenticated",
    "notConfigured",
    "rateLimited",
    "notEntitled",
    "invalid",
    "providerError",
    /** No words heard; nothing was written to the thread. */
    "unclear",
]);

export type SpeakStatus = typeof SpeakStatus.Type;

// A privacy boundary: the clip plus only what the model needs in this ledger's terms. No ids, balances or history.
const ledgerArgs = {
    /** The turn whose answer the person is looking at, -1 for none. Left out, the newest turns are the history. */
    after: Schema.optional(Schema.Number),
    /** The turn behind the card still waiting to be saved, -1 for none: what a correction corrects. */
    card: Schema.optional(Schema.Number),
    accounts: Schema.Array(Schema.String),
    aiConsent: Schema.optional(Schema.Number),
    categoryTree: Schema.Array(Schema.Struct({ children: Schema.Array(Schema.String), name: Schema.String })),
    currency: Schema.String,
    language: Schema.optional(Schema.String),
    shareAnalytics: Schema.optional(Schema.Boolean),
    threadId: Schema.String,
    /** `YYYY-MM-DD` in the device's local calendar. */
    today: Schema.String,
};

export const voiceEntryArgs = {
    dictate: Schema.optional(Schema.Boolean),
    ...ledgerArgs,
    /** AAC in an MP4 container, as the client records it. */
    audio: Schema.instanceOf(ArrayBuffer),
    /** Names the capture a clip without a take spends. */
    captureId: Schema.optional(Schema.String),
    /** The take whose stream broke: its slot is already reserved, so the clip spends that credit. */
    takeId: Schema.optional(Schema.String),
};

export const MAX_TRANSCRIPT_LENGTH = 1000;

export const speakTextArgs = {
    dictate: Schema.optional(Schema.Boolean),
    ...ledgerArgs,
    /** Names the capture words without a take spend: typed ones, or a take sent again. */
    captureId: Schema.optional(Schema.String),
    /** From `openStream`. Lets the final transcript reuse the draft a preview already started. */
    takeId: Schema.optional(Schema.String),
    transcript: Schema.String,
};

export const lookArgs = {
    ...ledgerArgs,
    captureId: Schema.String,
    image: Schema.instanceOf(ArrayBuffer),
    /** ISO 3166-1 alpha-2, to break a currency symbol's tie. */
    regionCode: Schema.optional(Schema.String),
};

export const previewTextArgs = {
    ...ledgerArgs,
    /** The chat these words will be sent to, whose changes they may correct. */
    chatId: Schema.optional(Schema.String),
    dictate: Schema.optional(Schema.Boolean),
    takeId: Schema.String,
    transcript: Schema.String,
};

const checkedLedgerFields = {
    currency: CurrencyCode,
    language: Schema.optional(LanguageTag),
    today: IsoDay,
};

export const VoiceEntryInput = Schema.Struct({
    ...voiceEntryArgs,
    ...checkedLedgerFields,
    audio: AudioClip,
}).check(withinNameBudget);

export const SpeakTextInput = Schema.Struct({
    ...speakTextArgs,
    ...checkedLedgerFields,
    transcript: Schema.String.check(Schema.isMaxLength(MAX_TRANSCRIPT_LENGTH)),
}).check(withinNameBudget);

export const LookInput = Schema.Struct({
    ...lookArgs,
    ...checkedLedgerFields,
    image: JpegImage,
    regionCode: Schema.optional(RegionCode),
}).check(withinNameBudget);

export const PreviewTextInput = Schema.Struct({
    ...previewTextArgs,
    ...checkedLedgerFields,
    transcript: Schema.String.check(Schema.isMaxLength(MAX_TRANSCRIPT_LENGTH)),
}).check(withinNameBudget);

export const hearArgs = {
    aiConsent: Schema.optional(Schema.Number),
    audio: Schema.instanceOf(ArrayBuffer),
    captureId: Schema.String,
    language: Schema.optional(Schema.String),
    shareAnalytics: Schema.optional(Schema.Boolean),
};

export const HearInput = Schema.Struct({ ...hearArgs, audio: AudioClip, language: Schema.optional(LanguageTag) });

export const HearResult = Schema.Struct({ status: SpeakStatus, transcript: Schema.NullOr(Schema.String) });

export type HearResult = typeof HearResult.Type;

export const openStreamArgs = {
    dictate: Schema.optional(Schema.Boolean),
    aiConsent: Schema.optional(Schema.Number),
    /** Typing over a take or sending it again shares one reservation. */
    captureId: Schema.optional(Schema.String),
    shareAnalytics: Schema.optional(Schema.Boolean),
    /** Left out for a first take: the thread is opened in the same call. */
    threadId: Schema.optional(Schema.String),
};

export const StreamSession = Schema.Union([
    Schema.Struct({ kind: Schema.Literal("elevenlabs"), model: Schema.String, token: Schema.String }),
    Schema.Struct({
        clientSecret: Schema.String,
        expiresAt: Schema.Number,
        kind: Schema.Literal("openai"),
        model: Schema.String,
    }),
    Schema.Struct({ kind: Schema.Literal("clip") }),
]);

export type StreamSession = typeof StreamSession.Type;

export const OpenStreamResult = Schema.Struct({
    session: Schema.NullOr(StreamSession),
    status: SpeakStatus,
    /** A failed token can still leave a credit for a fallback clip. */
    takeId: Schema.optional(Schema.NullOr(Schema.String)),
    threadId: Schema.optional(Schema.NullOr(Schema.String)),
    /** Single-use, valid 15 minutes: the phone opens the ElevenLabs realtime socket with it. */
    token: Schema.NullOr(Schema.String),
});

export type OpenStreamResult = typeof OpenStreamResult.Type;

export const SpeakResult = Schema.Struct({
    /** The turn the transcript landed on; the draft answers at the same order. */
    order: Schema.NullOr(Schema.Number),
    status: SpeakStatus,
    transcript: Schema.NullOr(Schema.String),
});

export type SpeakResult = typeof SpeakResult.Type;

export const StartThreadResult = Schema.Struct({
    status: Schema.Literals(["ok", "unauthenticated", "rateLimited"]),
    threadId: Schema.NullOr(Schema.String),
});

export type StartThreadResult = typeof StartThreadResult.Type;

export const VoiceTurn = Schema.Struct({
    /** The parse failed after `speakText` had already answered, so no draft is coming. */
    failed: Schema.optional(Schema.Boolean),
    order: Schema.Number,
    /** The draft so far while the model is still writing. Never savable. */
    partial: Schema.optional(ProposedDraft),
    proposed: Schema.NullOr(ProposedDraft),
    /** A preview of a sentence that may still go on. */
    provisional: Schema.optional(Schema.Boolean),
    said: Schema.String,
    takeId: Schema.optional(Schema.String),
});

export type VoiceTurn = typeof VoiceTurn.Type;

const BegunTurn = Schema.Struct({
    /** The question whose answer is on screen. */
    asked: Schema.optional(VoiceQuestion),
    attempt: Schema.Number,
    /** The changes shown and not saved yet. */
    planned: Schema.optional(Schema.Array(PlanStep)),
    reuse: Schema.Boolean,
    previous: Schema.NullOr(Schema.Struct({ draft: VoiceDraft, said: Schema.String })),
    order: Schema.Number,
    turnId: Id("voiceTurns"),
    /** The previous sentence when it lacked only its amount. */
    unfinished: Schema.optional(Schema.String),
});

export default GroupSpec.make()
    .addFunction(
        FunctionSpec.publicMutation({ args: () => ({}), name: "startThread", returns: () => StartThreadResult })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({ idleLimitMs: Schema.optional(Schema.Number), threadId: Schema.String }),
            name: "expireThread",
            returns: () => Schema.Null,
        })
    )
    .addFunction(FunctionSpec.convexPublicQuery<typeof listTurns>()("listTurns"))
    .addFunction(
        FunctionSpec.publicQuery({
            args: () => ({ threadId: Schema.String }),
            name: "turns",
            returns: () => Schema.Array(VoiceTurn),
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            args: () => ({ threadId: Schema.String }),
            name: "threadOwner",
            returns: () => Schema.NullOr(Schema.String),
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({
                after: Schema.optional(Schema.Number),
                card: Schema.optional(Schema.Number),
                captureAttemptId: Schema.optional(Schema.String),
                context: Schema.String,
                inChat: Schema.optional(Schema.Boolean),
                mode: Schema.Literals(["preview", "final", "paid"]),
                said: Schema.String,
                takeId: Schema.optional(Schema.String),
                threadId: Schema.String,
            }),
            name: "beginTurn",
            returns: () => Schema.NullOr(BegunTurn),
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({
                attempt: Schema.Number,
                preview: Schema.optional(Schema.Boolean),
                result: Schema.Union([
                    Schema.Struct({ partial: ProposedDraft }),
                    Schema.Struct({ proposed: ProposedDraft }),
                    Schema.Struct({ failed: Schema.Literal(true) }),
                ]),
                turnId: Id("voiceTurns"),
            }),
            name: "answerTurn",
            returns: () => Schema.Struct({ retry: Schema.Boolean }),
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            args: () => ({ turnId: Id("voiceTurns") }),
            name: "answerOf",
            returns: () => Schema.Struct({ failed: Schema.Boolean, proposed: Schema.NullOr(ProposedDraft) }),
        })
    )
    .addFunction(FunctionSpec.publicAction({ args: () => hearArgs, name: "hear", returns: () => HearResult }))
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({ userId: Schema.String }),
            name: "forgetUser",
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.publicMutation({
            args: () => ({ threadId: Schema.String }),
            name: "endThread",
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({ ...CaptureAttempt.fields, dictate: Schema.optional(Schema.Boolean) }),
            name: "admit",
            returns: () => CaptureAdmission,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({ captureId: Id("voiceCaptures") }),
            name: "expireCapture",
            returns: () => Schema.Null,
        })
    )
    .addFunction(FunctionSpec.publicAction({ args: () => voiceEntryArgs, name: "speak", returns: () => SpeakResult }))
    .addFunction(
        FunctionSpec.publicAction({ args: () => openStreamArgs, name: "openStream", returns: () => OpenStreamResult })
    )
    .addFunction(
        FunctionSpec.publicAction({ args: () => speakTextArgs, name: "speakText", returns: () => SpeakResult })
    )
    .addFunction(FunctionSpec.publicAction({ args: () => lookArgs, name: "look", returns: () => SpeakResult }))
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({ attemptId: Schema.String, proposed: ProposedDraft, threadId: Schema.String }),
            name: "landSight",
            returns: () => Schema.NullOr(Schema.Number),
        })
    )
    .addFunction(
        FunctionSpec.publicAction({ args: () => previewTextArgs, name: "previewText", returns: () => SpeakResult })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({
                captureId: Schema.optional(Schema.String),
                dictate: Schema.optional(Schema.Boolean),
                realtime: Schema.Boolean,
                threadId: Schema.optional(Schema.String),
            }),
            name: "admitStream",
            returns: () =>
                Schema.Union([
                    Schema.Struct({
                        status: Schema.Literal("ok"),
                        takeId: Schema.NullOr(Schema.String),
                        threadId: Schema.String,
                    }),
                    Schema.Struct({
                        status: Schema.Literals(["invalid", "notEntitled", "rateLimited", "unauthenticated"]),
                    }),
                ]),
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({
                releaseOnly: Schema.optional(Schema.Boolean),
                takeId: Schema.optional(Schema.String),
                threadId: Schema.String,
            }),
            name: "spendStream",
            returns: () => Schema.NullOr(Schema.Struct({ attemptId: Schema.optional(Schema.String) })),
        })
    );
