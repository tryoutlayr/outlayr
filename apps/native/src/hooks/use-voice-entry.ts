import { MAX_DICTATION_PREVIEWS } from "@outlayr/backend/confect/lib/voiceDraft";
import type { StreamSession } from "@outlayr/backend/confect/voiceEntry.spec";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { DEVICE_ZONE } from "@outlayr/money/zoned-calendar";
import { useQueries } from "convex/react";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Option from "effect/Option";
import { useRef, useState } from "react";
import type { RefObject } from "react";
import type { SharedValue } from "react-native-reanimated";

import { newId } from "@/domain/ids";
import {
    judgeSilence,
    sameWords,
    localIsoDate,
    startSilenceWatch,
    shouldPreview,
    turnResult,
    voiceTurnsOf,
    voiceTakeProperties,
} from "@/domain/voice-entry";
import type { SilenceWatch, VoiceTurn, VoiceFailure, VoiceTakeMetrics } from "@/domain/voice-entry";
import type { CapturePool } from "@/hooks/use-capture-pool";
import { useRealtimeTranscript } from "@/hooks/use-realtime-transcript";
import type { RealtimeStart, RealtimeTranscript, Take } from "@/hooks/use-realtime-transcript";
import { cameraPick, libraryPick, photosFrom } from "@/hooks/use-receipt-scan";
import type { ScanPhoto } from "@/hooks/use-receipt-scan";
import { trackCapturesWall } from "@/hooks/use-usage-limits";
import { duringHandoff } from "@/lib/app-handoff";
import { VOICE_TURNS_QUERY, voiceThreadTransport } from "@/lib/cloud-ai";
import type {
    DraftField,
    DraftMiss,
    Guide,
    OpenScreen,
    PlanStep,
    ReceiptDraft,
    SpeakRefusal,
    SpeakRequest,
    ThreadRefusal,
    ThreadTurn,
    VoiceDraft,
    VoiceQuestion,
    VoiceQuote,
    VoiceThreadTransport,
} from "@/lib/cloud-ai";
import type { CloudError } from "@/lib/cloud-error";
import { useLatest, useOnMount, useLayoutMirror } from "@/lib/lifecycle";
import { pendingPick } from "@/lib/pending-pick";
import { researchClient } from "@/lib/posthog";
import { voiceKeyterms } from "@/lib/realtime-scribe";
import { TranscriptStreamError } from "@/lib/transcript-stream";
import { RECEIPT_SCAN_TIMEOUT, timedCaptureCommand, VOICE_SPEAK_TIMEOUT } from "@/state/capture-commands";
import { entryMedia, fromCommand, voidFlowCommand } from "@/state/entry-commands";
import { logged } from "@/state/entry-save";
import type { OriSaid } from "@/state/ori-unsent";
import { useAtomCommand } from "@/state/use-atom-command";

const hearCommand = timedCaptureCommand<Effect.Success<ReturnType<VoiceThreadTransport["hear"]>>, CloudError>({
    operation: "speak",
    timeout: VOICE_SPEAK_TIMEOUT,
});

const speakCommand = timedCaptureCommand<Effect.Success<ReturnType<VoiceThreadTransport["speakText"]>>, CloudError>({
    operation: "speak",
    timeout: VOICE_SPEAK_TIMEOUT,
});

const lookCommand = timedCaptureCommand<Effect.Success<ReturnType<VoiceThreadTransport["look"]>>, CloudError>({
    operation: "scan",
    timeout: RECEIPT_SCAN_TIMEOUT,
});

const streamCommand = timedCaptureCommand<Effect.Success<ReturnType<VoiceThreadTransport["openStream"]>>, CloudError>({
    operation: "speak",
    timeout: VOICE_SPEAK_TIMEOUT,
});

export type { VoiceFailure } from "@/domain/voice-entry";

/** Longer than the server's own 10 s limit on a parse. */
const DRAFT_TIMEOUT = Duration.seconds(12);

export type VoicePhase<Context = unknown> =
    | { kind: "idle" }
    | { kind: "starting" }
    | { kind: "listening" }
    | { kind: "sending"; text: string | null }
    | { context: Context; kind: "thinking"; order: number; text: string }
    | {
          /** What a correction set, or null when the sentence described a new entry. */
          changed: readonly DraftField[] | null;
          context: Context;
          draft: VoiceDraft;
          kind: "review";
          order: number;
          quotes: readonly VoiceQuote[] | null;
          /** What a photographed receipt lists, for the entry to keep. */
          receipt: ReceiptDraft | null;
      }
    | {
          /** Null when it is not a change to the plan that was showing. */
          changed: readonly DraftField[] | null;
          context: Context;
          kind: "planned";
          order: number;
          plan: readonly PlanStep[];
          text: string;
      }
    | {
          /** How to do what they asked about. */
          guide: Guide | null;
          /** The screen that can finish what this one cannot. */
          handoff: "installments" | null;
          kind: "missed";
          miss: DraftMiss;
          /** The part of the app that was asked for. */
          open: OpenScreen | null;
          order: number;
          text: string;
      }
    | { kind: "answered"; order: number; question: VoiceQuestion; text: string }
    | { kind: "failed"; reason: VoiceFailure; transcript: string | null };

/** A photo sent to Ori. */
export interface Sight {
    captureId: string;
    /** The JPEG that was sent; null until it is ready. */
    image: ArrayBuffer | null;
    photo: ScanPhoto;
}

export type PhotoSource = "camera" | "library";

/** Takes the words and photos instead of the thread, and answers them itself. `id` is the chat they go to. */
export interface OriChatPort {
    deliver: (said: OriSaid) => void;
    id: string;
}

interface UseVoiceEntryArgs<Context> {
    context: Context;
    /** The subtag Scribe takes as `language_code`, like `es`. */
    language: string;
    pool?: CapturePool;
    /** ISO 3166-1 alpha-2, to tell apart the currencies that share a symbol in a photo. */
    regionCode?: string;
    zone?: LedgerZone;
    request: Omit<SpeakRequest, "after" | "audio" | "card" | "captureId" | "takeId" | "threadId" | "today">;
    transport?: VoiceThreadTransport;
    /** Opens without listening. */
    waits?: boolean;
    chat?: OriChatPort;
}

export interface UseVoiceEntryResult<Context> {
    attach: (source: PhotoSource) => void;
    cancel: () => void;
    /** Gives up the recording or the photo that is on its way to the chat, which never gets it. */
    drop: () => void;
    finish: () => void;
    heard: string | null;
    /** Closes an open mic without sending, back to the last answer or to rest. */
    hush: () => void;
    level: SharedValue<number>;
    listenAgain: () => void;
    /** The words heard so far while listening. */
    partial: string;
    preview: ThreadTurn | null;
    phase: VoicePhase<Context>;
    picking: boolean;
    retry: () => void;
    /** Names what is being said now, and stays its id once a chat has it. */
    saying: string;
    sendText: (text: string) => void;
    /** The photo behind the current phase, or null when it came from words. */
    sight: Sight | null;
    threadId: string | null;
    turns: VoiceTurn[];
}

const NO_TURNS: readonly ThreadTurn[] = [];

const FAILURE_FOR = {
    invalid: "provider",
    invalidResponse: "provider",
    notConfigured: "notConfigured",
    notEntitled: "notEntitled",
    providerError: "provider",
    rateLimited: "rateLimited",
    unauthenticated: "unauthenticated",
    unclear: "silent",
} as const satisfies Record<SpeakRefusal, VoiceFailure>;

const THREAD_FAILURE_FOR = {
    invalidResponse: "provider",
    rateLimited: "rateLimited",
    unauthenticated: "unauthenticated",
} as const satisfies Record<ThreadRefusal, VoiceFailure>;

function settledPhaseOf<Context>(phase: VoicePhase<Context>, turns: readonly ThreadTurn[]): VoicePhase<Context> {
    if (phase.kind !== "thinking") {
        return phase;
    }
    const result = turnResult(turns.find(({ order }) => order === phase.order));
    return result?.kind === "review" || result?.kind === "planned"
        ? { ...result, context: phase.context }
        : (result ?? phase);
}

function heardIn(phase: VoicePhase, turns: readonly ThreadTurn[]): string | null {
    const said = (order: number) => turns.find((turn) => !turn.provisional && turn.order === order)?.said ?? null;
    switch (phase.kind) {
        case "sending": {
            return phase.text;
        }
        case "thinking": {
            return said(phase.order) ?? phase.text;
        }
        case "review": {
            return said(phase.order);
        }
        case "answered":
        case "missed":
        case "planned": {
            return said(phase.order) ?? phase.text;
        }
        case "failed": {
            return phase.transcript;
        }
        default: {
            return null;
        }
    }
}

/** One request, from its first microphone or sentence until its answer. The server counts its name once. */
interface Capture {
    readonly id: string;
    previews: number;
    /** The turn the server took the words on. A later request needs another name once its answer shows. */
    landed: number | null;
    /** Set once a call has carried the name: its answer can be lost after the server counted it. */
    sent: boolean;
}

const newCapture = (): Capture => ({ id: newId(), landed: null, previews: 0, sent: false });

type Attempt = {
    readonly capture: Capture;
    /** The chat that was open when it was said, which keeps it if another one opens. */
    readonly chat: OriChatPort | undefined;
    /** The stream's own payment, good for one send. */
    readonly takeId: string | null;
} & (
    | { readonly image: ArrayBuffer; readonly kind: "photo"; readonly photo: ScanPhoto }
    | { readonly kind: "take"; readonly take: Take }
    | { readonly kind: "typed"; readonly text: string }
);

function attemptText(attempt: Attempt): string | null {
    if (attempt.kind === "typed") {
        return attempt.text;
    }
    if (attempt.kind === "photo") {
        return null;
    }
    return attempt.take.kind === "transcript" ? attempt.take.text : null;
}

interface SendingPhoto extends Sight {
    chat: Attempt["chat"];
}

const sightOf = (attempt: Attempt): SendingPhoto | null =>
    attempt.kind === "photo"
        ? { captureId: attempt.capture.id, chat: attempt.chat, image: attempt.image, photo: attempt.photo }
        : null;

const sightKey = (threadId: string | null, order: number) => `${threadId}:${order}`;

function sightIn(
    phase: VoicePhase,
    threadId: string | null,
    sights: ReadonlyMap<string, Sight>,
    sending: Sight | null
): Sight | null {
    switch (phase.kind) {
        case "failed":
        case "sending": {
            return sending;
        }
        case "answered":
        case "missed":
        case "planned":
        case "review":
        case "thinking": {
            return sights.get(sightKey(threadId, phase.order)) ?? null;
        }
        default: {
            return null;
        }
    }
}

function speakAttempt(
    api: VoiceThreadTransport,
    ledger: Omit<SpeakRequest, "audio" | "captureId" | "takeId">,
    attempt: Exclude<Attempt, { kind: "photo" }>
) {
    const request: Omit<SpeakRequest, "audio"> = { ...ledger, captureId: attempt.capture.id };
    if (attempt.takeId !== null) {
        request.takeId = attempt.takeId;
    }
    return attempt.kind === "take" && attempt.take.kind === "clip"
        ? api.speak({ ...request, audio: attempt.take.audio })
        : api.speakText({ ...request, transcript: attemptText(attempt) ?? "" });
}

interface ActiveTake extends VoiceTakeMetrics {
    lastPreview: string | null;
    words: string;
    previewing: boolean;
    previewAt: number | null;
    previews: number;
    /** False for typed words and for a take sent again, whose own event has already gone out. */
    spoken: boolean;
    takeId: string | null;
}

const activeTake = (startedAt: number, spoken: boolean): ActiveTake => ({
    startedAt,
    listeningAt: null,
    firstWordsAt: null,
    lastSpeechAt: null,
    finishAt: null,
    endedBy: null,
    connectionDropped: false,
    previews: 0,
    lastPreview: null,
    words: "",
    previewing: false,
    previewAt: null,
    spoken,
    takeId: null,
});

function endTake(
    ref: RefObject<ActiveTake | null>,
    result: "answered" | "cancelled" | "drafted" | "sent" | VoiceFailure
) {
    const take = ref.current;
    if (take === null) {
        return;
    }
    ref.current = null;
    if (take.spoken) {
        researchClient()?.capture("voice_take_ended", voiceTakeProperties(take, result, Date.now()));
    }
}

/** The last answer shown. */
interface Answered<Context> {
    phase: Extract<VoicePhase<Context>, { kind: "answered" | "missed" | "planned" | "review" }>;
    threadId: string | null;
}

const waitsForSave = <Context>(phase: VoicePhase<Context>): phase is Reviewed<Context>["phase"] =>
    phase.kind === "review" || phase.kind === "planned";

const isAnswer = <Context>(phase: VoicePhase<Context>): phase is Answered<Context>["phase"] =>
    phase.kind === "answered" || phase.kind === "missed" || waitsForSave(phase);

/** The last card or plan shown, which the next sentence may correct. */
export interface Reviewed<Context = unknown> {
    phase: Extract<VoicePhase<Context>, { kind: "planned" | "review" }>;
    /** Its words, for when the thread they were said on is gone. */
    said: string | null;
    threadId: string | null;
}

const answeredOrder = (answered: Pick<Answered<unknown>, "phase" | "threadId"> | null, threadId: string) =>
    answered?.threadId === threadId ? answered.phase.order : -1;

interface VoicePorts<Context> {
    api: VoiceThreadTransport;
    activeRef: RefObject<ActiveTake | null>;
    captureRef: RefObject<Capture>;
    /** Remembers which photo an answer is about. */
    keepSight: (threadId: string, order: number, sight: Sight) => void;
    latest: RefObject<{
        answered: Answered<Context> | null;
        reviewed: Reviewed<Context> | null;
        chat: UseVoiceEntryArgs<Context>["chat"];
        context: Context;
        regionCode: string | undefined;
        request: UseVoiceEntryArgs<Context>["request"];
        zone: LedgerZone;
    }>;
    pool: CapturePool | undefined;
    retryRef: RefObject<Attempt | null>;
    setPhase: (phase: VoicePhase<Context>) => void;
    setPreviewTake: (id: string | null) => void;
    setSaying: (captureId: string) => void;
    /** The photo being sent, null for words. */
    setSending: (photo: SendingPhoto | null) => void;
    setThreadId: (threadId: string | null) => void;
    speakAbortRef: RefObject<AbortController | null>;
    start: (flow: Effect.Effect<void>) => void;
    takeRef: RefObject<number>;
    threadRef: RefObject<string | null>;
    transcriptRef: RefObject<RealtimeTranscript>;
    watchRef: RefObject<SilenceWatch | null>;
}

function supersedeTake({
    activeRef,
    speakAbortRef,
    takeRef,
    transcriptRef,
    watchRef,
}: Pick<VoicePorts<unknown>, "activeRef" | "speakAbortRef" | "takeRef" | "transcriptRef" | "watchRef">) {
    endTake(activeRef, "cancelled");
    takeRef.current += 1;
    watchRef.current = null;
    speakAbortRef.current?.abort();
    speakAbortRef.current = null;
    transcriptRef.current.cancel();
}

function dropThread<Context>(ports: VoicePorts<Context>) {
    const { api, setThreadId, start, threadRef } = ports;
    const id = threadRef.current;
    threadRef.current = null;
    setThreadId(null);
    if (id !== null) {
        start(api.end(id).pipe(Effect.catchCause(() => Effect.void)));
    }
}

function fail<Context>(
    ports: VoicePorts<Context>,
    take: number,
    reason: VoiceFailure,
    transcript: string | null = null
) {
    if (take === ports.takeRef.current && ports.activeRef.current) {
        endTake(ports.activeRef, reason);
        ports.setPhase({ kind: "failed", reason, transcript });
    }
}

function failInterruptedTake<Context>(
    ports: VoicePorts<Context>,
    reason: VoiceFailure,
    { chat }: Pick<Attempt, "chat"> = ports.latest.current
) {
    const words = ports.activeRef.current?.words;
    if (words) {
        ports.retryRef.current = { capture: ports.captureRef.current, chat, kind: "typed", takeId: null, text: words };
    }
    fail(ports, ports.takeRef.current, reason, words || null);
}

/** A request already sent may finish on a full pool; a new one goes to the paywall. */
function stopAtPool<Context>(ports: VoicePorts<Context>, capture: Capture, transcript: string | null): boolean {
    if (ports.pool?.full !== true || capture.sent) {
        return false;
    }
    fail(ports, ports.takeRef.current, "notEntitled", transcript);
    ports.pool.openPaywall();
    return true;
}

/** For words that have no stream to open the thread for them. */
const openThread = Effect.fn("VoiceEntry.openThread")(function* openThread<Context>(
    ports: VoicePorts<Context>,
    take: number,
    transcript: string | null
) {
    const { api, setThreadId, takeRef, threadRef } = ports;
    // Offline, the call would wait for a connection and leave the request sending.
    const started = yield* api.start().pipe(Effect.timeoutOption(VOICE_SPEAK_TIMEOUT), Effect.exit);
    const opened = Exit.isSuccess(started) ? Option.getOrNull(started.value) : null;
    if (take !== takeRef.current) {
        if (opened?.ok) {
            yield* api.end(opened.threadId).pipe(Effect.catchCause(() => Effect.void));
        }
        return null;
    }
    if (opened === null) {
        fail(ports, take, Exit.isFailure(started) ? "offline" : "timeout", transcript);
        return null;
    }
    if (!opened.ok) {
        fail(ports, take, THREAD_FAILURE_FOR[opened.reason], transcript);
        return null;
    }
    threadRef.current = opened.threadId;
    setThreadId(opened.threadId);
    return opened.threadId;
});

const openTakeStream: <Context>(ports: VoicePorts<Context>, take: number) => Effect.Effect<StreamSession | null> =
    Effect.fn("VoiceEntry.openTakeStream")(function* openTakeStreamFor<Context>(
        ports: VoicePorts<Context>,
        take: number
    ) {
        const { api, captureRef, speakAbortRef, takeRef, threadRef } = ports;
        const capture = captureRef.current;
        const id = threadRef.current;
        if (take !== takeRef.current) {
            return null;
        }
        const controller = new AbortController();
        // A fresh thread may still need closing after cancellation, so wait for its id.
        if (id !== null) {
            speakAbortRef.current = controller;
        }
        const sentBefore = capture.sent;
        const { dictate } = ports.latest.current.request;
        capture.sent = true;
        const result = yield* fromCommand(streamCommand, {
            call: api.openStream({
                captureId: capture.id,
                ...(dictate && { dictate }),
                ...(id !== null && { threadId: id }),
            }),
            signal: controller.signal,
        }).pipe(Effect.exit);
        const answer = Exit.isSuccess(result) ? Option.getOrNull(result.value) : null;
        if (answer?.ok && answer.takeId === null) {
            // Without a live stream the server counts the clip instead.
            capture.sent = sentBefore;
        } else if (answer?.ok === false && answer.reason === "notEntitled") {
            capture.sent = false;
        }
        if (take !== takeRef.current || !ports.activeRef.current) {
            if (id === null && answer?.ok) {
                yield* api.end(answer.threadId).pipe(Effect.catchCause(() => Effect.void));
            }
            return null;
        }
        if (Exit.isFailure(result)) {
            fail(ports, take, "offline");
            return null;
        }
        if (answer === null) {
            fail(ports, take, "timeout");
            return null;
        }
        if (answer.ok) {
            threadRef.current = answer.threadId;
            ports.setThreadId(answer.threadId);
            ports.activeRef.current.takeId = answer.takeId;
            if (dictate) {
                ports.setPreviewTake(answer.takeId);
            }
            return answer.session;
        }
        if (answer.reason === "invalid" && id !== null) {
            // The server sweeps threads idle for an hour: reopen once on a fresh thread.
            dropThread(ports);
            return yield* openTakeStream(ports, take);
        }
        const reason = FAILURE_FOR[answer.reason];
        yield* trackCapturesWall(reason, ports.pool?.db);
        fail(ports, take, reason);
        return null;
    });

/** The words of an attempt. Null when a recording could not be turned into any, which has been said by then. */
const wordsOf = Effect.fn("VoiceEntry.wordsOf")(function* wordsOf<Context>(
    ports: VoicePorts<Context>,
    take: number,
    attempt: Attempt
) {
    if (attempt.kind !== "take" || attempt.take.kind !== "clip") {
        return attemptText(attempt) ?? "";
    }
    const { api, latest, retryRef, speakAbortRef, takeRef } = ports;
    const { capture } = attempt;
    const controller = new AbortController();
    speakAbortRef.current = controller;
    const { language } = latest.current.request;
    const result = yield* fromCommand(hearCommand, {
        call: api.hear({
            audio: attempt.take.audio,
            captureId: capture.id,
            ...(language !== undefined && { language }),
        }),
        signal: controller.signal,
    }).pipe(Effect.exit);
    if (take !== takeRef.current) {
        return null;
    }
    if (Exit.isFailure(result)) {
        fail(ports, take, "offline");
        return null;
    }
    const heard = Option.getOrNull(result.value);
    if (heard?.ok) {
        return heard.transcript;
    }
    if (heard === null) {
        fail(ports, take, "timeout");
        return null;
    }
    retryRef.current = null;
    const reason = FAILURE_FOR[heard.reason];
    yield* trackCapturesWall(reason, ports.pool?.db);
    fail(ports, take, reason);
    return null;
});

const handOver = Effect.fn("VoiceEntry.handOver")(function* handOver<Context>(
    ports: VoicePorts<Context>,
    take: number,
    attempt: Attempt
) {
    const { activeRef, captureRef, retryRef, takeRef, threadRef } = ports;
    const { capture, chat, takeId } = attempt;
    retryRef.current = { ...attempt, takeId: null };
    const text = yield* wordsOf(ports, take, attempt);
    if (text === null || chat === undefined || take !== takeRef.current) {
        return;
    }
    const takeThreadId = threadRef.current;
    // Transcribing the clip again settled what its take had reserved.
    const live = attempt.kind === "take" && attempt.take.kind === "transcript";
    endTake(activeRef, "sent");
    retryRef.current = null;
    captureRef.current = newCapture();
    ports.setSaying(captureRef.current.id);
    ports.setSending(null);
    ports.setPhase({ kind: "idle" });
    chat.deliver({
        id: capture.id,
        photo: attempt.kind === "photo" ? { image: attempt.image, shown: attempt.photo } : null,
        take: live && takeId !== null && takeThreadId !== null ? { takeId, takeThreadId } : null,
        text,
    });
});

const sendAttempt: <Context>(
    ports: VoicePorts<Context>,
    take: number,
    attempt: Attempt,
    resent?: boolean
) => Effect.Effect<void> = Effect.fn("VoiceEntry.sendAttempt")(function* sendAttemptOf<Context>(
    ports: VoicePorts<Context>,
    take: number,
    attempt: Attempt,
    resent = false
) {
    const { api, latest, retryRef, setPhase, speakAbortRef, takeRef } = ports;
    if (attempt.chat !== undefined) {
        yield* handOver(ports, take, attempt);
        return;
    }
    const { capture } = attempt;
    const text = attemptText(attempt);
    // Sent again, the take's payment may be spent, and the capture's name still covers it.
    const again: Attempt = { ...attempt, takeId: null };
    retryRef.current = again;
    const id = ports.threadRef.current ?? (yield* openThread(ports, take, text));
    const active = ports.activeRef.current;
    if (id === null || !active || take !== takeRef.current) {
        return;
    }
    const { answered, context: sentContext, regionCode, request: sentRequest, reviewed, zone } = latest.current;
    const controller = new AbortController();
    speakAbortRef.current = controller;
    capture.sent = true;
    const ledger = {
        ...sentRequest,
        after: answeredOrder(answered, id),
        card: answeredOrder(reviewed, id),
        threadId: id,
        today: localIsoDate(yield* DateTime.nowAsDate, zone),
    };
    const { signal } = controller;
    const result = yield* (
        attempt.kind === "photo"
            ? fromCommand(lookCommand, {
                  call: api.look({ ...ledger, captureId: capture.id, image: attempt.image, regionCode }),
                  signal,
              })
            : fromCommand(speakCommand, { call: speakAttempt(api, ledger, attempt), signal })
    ).pipe(Effect.exit);
    const settled = Exit.isSuccess(result) ? Option.getOrNull(result.value) : null;
    if (settled?.ok === false && settled.reason === "notEntitled") {
        capture.sent = false;
    }
    if (take !== takeRef.current) {
        return;
    }
    if (Exit.isFailure(result)) {
        fail(ports, take, "offline", text);
        return;
    }
    if (settled === null) {
        fail(ports, take, "timeout", text);
        return;
    }
    if (settled.ok) {
        capture.landed = settled.order;
        const sight = sightOf(attempt);
        if (sight !== null) {
            ports.keepSight(id, settled.order, sight);
        }
        const heard = text ?? settled.transcript ?? "";
        setPhase({ context: sentContext, kind: "thinking", order: settled.order, text: heard });
        // A reused preview answers through the thread, so if its server call died nothing else would end the wait.
        yield* Effect.sleep(DRAFT_TIMEOUT);
        if (take === takeRef.current && ports.activeRef.current === active) {
            fail(ports, take, "timeout", heard);
        }
        return;
    }
    if (settled.reason === "invalid") {
        dropThread(ports);
        if (!resent) {
            yield* sendAttempt(ports, take, again, true);
            return;
        }
    }
    // Asked again, words are said again, but a photo is already in hand.
    retryRef.current = attempt.kind === "photo" || sentRequest.dictate ? again : null;
    const reason = FAILURE_FOR[settled.reason];
    yield* trackCapturesWall(reason, ports.pool?.db);
    fail(ports, take, reason, settled.transcript ?? text);
});

const trimmedTake = (said: Take): Take => (said.kind === "transcript" ? { ...said, text: said.text.trim() } : said);

const finishTake = Effect.fn("VoiceEntry.finishTake")(function* finishTake<Context>(
    ports: VoicePorts<Context>,
    take: number,
    endedBy: NonNullable<VoiceTakeMetrics["endedBy"]>,
    silent = false
) {
    const { activeRef, setPhase, takeRef, transcriptRef, watchRef } = ports;
    const finishAt = yield* Clock.currentTimeMillis;
    // Checked and claimed with no yield between: a second tap or the silence judge would race this for one stream.
    const active = activeRef.current;
    if (!active || take !== takeRef.current || active.finishAt !== null) {
        return;
    }
    const { chat } = ports.latest.current;
    active.endedBy = endedBy;
    active.finishAt = finishAt;
    active.lastSpeechAt = watchRef.current?.lastSpeechAt ?? null;
    watchRef.current = null;
    if (silent) {
        transcriptRef.current.cancel();
        fail(ports, take, "silent");
        return;
    }
    setPhase({ kind: "sending", text: transcriptRef.current.partial || null });
    const finished = yield* Effect.tryPromise({
        catch: (error): VoiceFailure =>
            error instanceof TranscriptStreamError && error.reason === "silent" ? "silent" : "provider",
        try: () => transcriptRef.current.finish(),
    }).pipe(
        Effect.map((said) => ({ ok: true as const, said: trimmedTake(said) })),
        Effect.catch((reason) => Effect.succeed({ ok: false as const, reason }))
    );
    if (take !== takeRef.current) {
        return;
    }
    if (!finished.ok) {
        failInterruptedTake(ports, finished.reason, { chat });
        return;
    }
    const { said } = finished;
    if (said.kind === "transcript" && said.text === "") {
        failInterruptedTake(ports, "silent", { chat });
        return;
    }
    if (said.kind === "transcript") {
        setPhase({ kind: "sending", text: said.text });
    }
    yield* sendAttempt(ports, take, {
        capture: ports.captureRef.current,
        chat,
        kind: "take",
        take: said,
        takeId: active.takeId,
    });
});

/** Sends words or a recording that need no microphone: typed text, an example, or the last attempt again. */
const sendFlow = Effect.fn("VoiceEntry.send")(function* send<Context>(ports: VoicePorts<Context>, attempt: Attempt) {
    supersedeTake(ports);
    const take = ports.takeRef.current;
    const text = attemptText(attempt);
    ports.activeRef.current = activeTake(yield* Clock.currentTimeMillis, false);
    ports.retryRef.current = attempt;
    ports.setSending(sightOf(attempt));
    ports.setPhase({ kind: "sending", text });
    if (!stopAtPool(ports, attempt.capture, text)) {
        yield* sendAttempt(ports, take, attempt);
    }
});

const sendPhoto = Effect.fn("VoiceEntry.sendPhoto")(function* sendPhoto<Context>(
    ports: VoicePorts<Context>,
    photo: ScanPhoto,
    chat: Attempt["chat"]
) {
    supersedeTake(ports);
    const take = ports.takeRef.current;
    const capture = ports.captureRef.current;
    ports.activeRef.current = activeTake(yield* Clock.currentTimeMillis, false);
    ports.retryRef.current = null;
    ports.setSending({ captureId: capture.id, chat, image: null, photo });
    ports.setPhase({ kind: "sending", text: null });
    const prepared = yield* entryMedia
        .prepareReceiptImage(photo.uri)
        .pipe(Effect.catchCause(() => Effect.succeed(null)));
    if (take !== ports.takeRef.current) {
        return;
    }
    if (prepared === null) {
        fail(ports, take, "unreadable");
        return;
    }
    yield* sendFlow(ports, { capture, chat, image: prepared.bytes, kind: "photo", photo, takeId: null });
});

const attachPhoto = Effect.fn("VoiceEntry.attachPhoto")(function* attachPhoto<Context>(
    ports: VoicePorts<Context>,
    source: PhotoSource
) {
    const take = ports.takeRef.current;
    const { chat } = ports.latest.current;
    const pick =
        source === "camera"
            ? cameraPick("ori", () => take === ports.takeRef.current).pipe(
                  Effect.mapError((reason) => (reason === "denied" ? ("cameraDenied" as const) : reason))
              )
            : libraryPick("ori").pipe(Effect.mapError(() => "unreadable" as const));
    const photo = yield* pick.pipe(
        Effect.map((result) => photosFrom(result)[0]),
        Effect.catch((reason) =>
            Effect.sync(() => {
                if (take === ports.takeRef.current) {
                    ports.setSending(null);
                    ports.setPhase({ kind: "failed", reason, transcript: null });
                }
                return undefined;
            })
        )
    );
    if (photo !== undefined && take === ports.takeRef.current) {
        yield* sendPhoto(ports, photo, chat);
    }
});

function hearLevel<Context>(ports: VoicePorts<Context>, sample: number, at: number) {
    const { start, takeRef, watchRef } = ports;
    const watch = watchRef.current;
    if (watch === null) {
        return;
    }
    const judged = judgeSilence(watch, sample, at);
    watchRef.current = judged.watch;
    if (ports.latest.current.request.dictate && judged.verdict !== "tooLong" && judged.verdict !== "nothingSaid") {
        const last = judged.watch.lastSpeechAt;
        if (last !== null && at - last >= 700) {
            previewPause(ports, last);
        }
        return;
    }
    if (judged.verdict !== "keep") {
        start(
            finishTake(
                ports,
                takeRef.current,
                judged.verdict === "tooLong" ? "limit" : "silence",
                judged.verdict === "nothingSaid"
            )
        );
    }
}

function previewPause<Context>(ports: VoicePorts<Context>, lastSpeech: number) {
    const active = ports.activeRef.current;
    const capture = ports.captureRef.current;
    const threadId = ports.threadRef.current;
    if (
        !active?.takeId ||
        !threadId ||
        active.previewing ||
        active.previewAt === lastSpeech ||
        !active.words ||
        capture.previews >= MAX_DICTATION_PREVIEWS
    ) {
        return;
    }
    if (active.lastPreview !== null && sameWords(active.lastPreview, active.words)) {
        return;
    }
    capture.previews += 1;
    active.previewing = true;
    active.previewAt = lastSpeech;
    sendPreview(ports, active, threadId, active.takeId, active.words);
}

function hearPartial<Context>(ports: VoicePorts<Context>, text: string, probability?: number) {
    const active = ports.activeRef.current;
    const threadId = ports.threadRef.current;
    if (!active || !text.trim()) {
        return;
    }
    active.firstWordsAt ??= Date.now();
    if (ports.latest.current.request.dictate) {
        active.words = text.trim();
        return;
    }
    if (
        // Scribe can write a word into silence, so nothing is read before the microphone hears a voice.
        ports.watchRef.current?.lastSpeechAt == null ||
        !threadId ||
        !active.takeId ||
        !shouldPreview(text, probability, active.lastPreview, active.previews)
    ) {
        return;
    }
    sendPreview(ports, active, threadId, active.takeId, text);
}

function sendPreview<Context>(
    ports: VoicePorts<Context>,
    active: ActiveTake,
    threadId: string,
    takeId: string,
    text: string
) {
    active.lastPreview = text;
    active.previews += 1;
    const { answered, chat, request, reviewed, zone } = ports.latest.current;
    const args = {
        ...request,
        ...(chat !== undefined && { chatId: chat.id }),
        after: answeredOrder(answered, threadId),
        card: answeredOrder(reviewed, threadId),
        threadId,
        takeId,
        today: localIsoDate(new Date(), zone),
        transcript: text,
    };
    ports.start(
        ports.api.previewText(args).pipe(
            Effect.catchCause(() => Effect.void),
            Effect.ensuring(
                Effect.sync(() => {
                    active.previewing = false;
                })
            )
        )
    );
}

function streamFailed<Context>(ports: VoicePorts<Context>, error: TranscriptStreamError) {
    const active = ports.activeRef.current;
    if (!active) {
        return;
    }
    if (error.reason === "offline") {
        active.connectionDropped = true;
        if (ports.latest.current.request.dictate && ports.watchRef.current) {
            ports.start(finishTake(ports, ports.takeRef.current, "limit"));
        }
    } else if (error.reason === "silent" && ports.watchRef.current) {
        failInterruptedTake(ports, "silent");
        supersedeTake(ports);
    }
}

const startTake = Effect.fn("VoiceEntry.startTake")(function* startTake<Context>(ports: VoicePorts<Context>) {
    const { setPhase, takeRef, transcriptRef, watchRef } = ports;
    const startedAt = yield* Clock.currentTimeMillis;
    supersedeTake(ports);
    ports.retryRef.current = null;
    ports.setPreviewTake(null);
    ports.setSending(null);
    ports.activeRef.current = activeTake(startedAt, true);
    if (stopAtPool(ports, ports.captureRef.current, null)) {
        return;
    }
    const take = takeRef.current;
    setPhase({ kind: "starting" });
    // Opening the stream reserves a slot, so it waits for a permission the person can still refuse.
    const allowed = yield* Deferred.make<boolean>();
    // The mic may open after the stream call failed, and a take the stream lost must not report listening.
    const listening = duringHandoff(
        Effect.promise(() =>
            transcriptRef.current
                .open(() => Deferred.doneUnsafe(allowed, Effect.succeed(true)))
                .catch((): RealtimeStart => "failed")
                .finally(() => Deferred.doneUnsafe(allowed, Effect.succeed(false)))
        )
    ).pipe(
        Effect.flatMap((began) =>
            Effect.gen(function* startListening() {
                const at = yield* Clock.currentTimeMillis;
                // A newer take already cancelled this one's microphone; cancelling again would stop the newer take.
                if (take !== takeRef.current) {
                    return;
                }
                const active = ports.activeRef.current;
                if (!active) {
                    transcriptRef.current.cancel();
                    return;
                }
                if (began !== "started") {
                    fail(ports, take, began === "denied" ? "denied" : "provider");
                    return;
                }
                active.listeningAt = at;
                watchRef.current = startSilenceWatch(at);
                setPhase({ kind: "listening" });
            })
        )
    );
    const opened = yield* Effect.all(
        {
            listening,
            session: Deferred.await(allowed).pipe(
                Effect.flatMap((yes) => (yes ? openTakeStream(ports, take) : Effect.succeed(null)))
            ),
        },
        { concurrency: "unbounded" }
    );
    if (take !== takeRef.current) {
        return;
    }
    if (!ports.activeRef.current || opened.session === null) {
        // Bumps the take, so a `finish` that raced the stream call cannot land with its own generic failure.
        supersedeTake(ports);
        return;
    }
    try {
        transcriptRef.current.attach(opened.session);
    } catch {
        // A throw here would leave the microphone recording.
        fail(ports, take, "provider");
        supersedeTake(ports);
    }
});

// Must render inside the Convex provider.
export function useVoiceEntry<Context>({
    chat,
    context,
    language,
    pool,
    regionCode,
    request,
    zone = DEVICE_ZONE,
    transport,
    waits = false,
}: UseVoiceEntryArgs<Context>): UseVoiceEntryResult<Context> {
    const [phase, setPhase] = useState<VoicePhase<Context>>({ kind: waits ? "idle" : "starting" });
    const [answered, setAnswered] = useState<Answered<Context> | null>(null);
    const [reviewed, setReviewed] = useState<Reviewed<Context> | null>(null);
    const [threadId, setThreadId] = useState<string | null>(null);
    const [sending, setSending] = useState<SendingPhoto | null>(null);
    const [picking, setPicking] = useState(false);
    const [sights, setSights] = useState<ReadonlyMap<string, Sight>>(() => new Map());
    const [previewTake, setPreviewTake] = useState<string | null>(null);
    /** Bumped by every cancel/listenAgain so a stop racing a start cannot land on the wrong take. */
    const takeRef = useRef(0);
    const watchRef = useRef<SilenceWatch | null>(null);
    const threadRef = useRef<string | null>(null);
    const [firstCapture] = useState(newCapture);
    const captureRef = useRef(firstCapture);
    const [saying, setSaying] = useState(firstCapture.id);
    const retryRef = useRef<Attempt | null>(null);
    const activeRef = useRef<ActiveTake | null>(null);
    const speakAbortRef = useRef<AbortController | null>(null);
    const runFlow = useAtomCommand(voidFlowCommand);
    const start = <E>(flow: Effect.Effect<void, E>) => {
        void runFlow(logged("Voice entry failed")(flow));
    };
    const [api] = useState(() => transport ?? voiceThreadTransport());

    const transcript = useRealtimeTranscript({
        keyterms: voiceKeyterms(request),
        language,
        onMicError: () => {
            const { current } = portsRef;
            failInterruptedTake(current, "provider");
            supersedeTake(current);
        },
        onPartial: (text, probability) => hearPartial(portsRef.current, text, probability),
        onStreamError: (error) => streamFailed(portsRef.current, error),
        onLevel: (sample, at) => hearLevel(portsRef.current, sample, at),
    });
    const transcriptRef = useLatest(transcript);

    const threadTurns: readonly ThreadTurn[] | Error | undefined = useQueries(
        threadId === null ? {} : { turns: { args: { threadId }, query: VOICE_TURNS_QUERY } }
    ).turns;
    const thread: readonly ThreadTurn[] = Array.isArray(threadTurns) ? threadTurns : NO_TURNS;

    const latest = useLatest({ answered, chat, context, regionCode, request, reviewed, zone });

    const ports: VoicePorts<Context> = {
        api,
        activeRef,
        captureRef,
        keepSight: (id, order, kept) => {
            setSights((before) => new Map(before).set(sightKey(id, order), kept));
        },
        latest,
        pool,
        retryRef,
        setPhase,
        setPreviewTake,
        setSaying,
        setSending,
        setThreadId,
        speakAbortRef,
        start,
        takeRef,
        threadRef,
        transcriptRef,
        watchRef,
    };
    const portsRef = useLatest(ports);

    useOnMount(() => {
        let disposed = false;
        queueMicrotask(() => {
            if (!disposed) {
                if (request.dictate) {
                    start(startTake(portsRef.current));
                    return;
                }
                const take = takeRef.current;
                const { chat: openChat } = latest.current;
                // Android can tear the app down under the camera, and the photo is handed over on the way back. Asked
                // before the mic opens, which would count another capture.
                start(
                    pendingPick("ori").pipe(
                        Effect.map((result) => (result === null ? undefined : photosFrom(result)[0])),
                        Effect.catchCause(() => Effect.succeed(undefined)),
                        Effect.flatMap((photo) => {
                            // Something was typed or attached meanwhile.
                            if (disposed || take !== takeRef.current) {
                                return Effect.void;
                            }
                            if (photo !== undefined) {
                                return sendPhoto(portsRef.current, photo, openChat);
                            }
                            return waits ? Effect.void : startTake(portsRef.current);
                        })
                    )
                );
            }
        });
        return () => {
            const id = threadRef.current;
            if (id !== null) {
                start(api.end(id).pipe(Effect.catchCause(() => Effect.void)));
            }
            disposed = true;
            supersedeTake(ports);
        };
    });

    const settledPhase = settledPhaseOf(phase, thread);
    if (settledPhase !== phase) {
        setPhase(settledPhase);
        if (isAnswer(settledPhase)) {
            setAnswered({ phase: settledPhase, threadId });
        }
        if (waitsForSave(settledPhase)) {
            setReviewed({ phase: settledPhase, said: heardIn(settledPhase, thread), threadId });
        }
    }

    useLayoutMirror([settledPhase], () => {
        if (settledPhase.kind === "missed") {
            endTake(activeRef, "unclear");
        }
        if (settledPhase.kind === "answered") {
            endTake(activeRef, "answered");
        }
        // Hushing shows an earlier answer again, and the request made since then is still unanswered.
        const { landed } = captureRef.current;
        const answeredNow = isAnswer(settledPhase)
            ? settledPhase.order === landed
            : landed !== null && settledPhase.kind === "failed" && settledPhase.reason === "unclear";
        if (answeredNow) {
            if (!request.dictate) {
                captureRef.current = newCapture();
            }
            retryRef.current = null;
        }
        if (settledPhase.kind === "failed") {
            endTake(activeRef, settledPhase.reason);
        }
        if (waitsForSave(settledPhase)) {
            endTake(activeRef, "drafted");
        }
    });

    const turns = voiceTurnsOf(thread);

    const heard = settledPhase === reviewed?.phase ? reviewed.said : heardIn(settledPhase, thread);

    const finish = () => {
        if (phase.kind === "listening") {
            start(finishTake(ports, takeRef.current, "tap"));
        }
    };

    const cancel = () => {
        supersedeTake(ports);
    };

    const hush = () => {
        if (phase.kind !== "starting" && phase.kind !== "listening") {
            return;
        }
        supersedeTake(ports);
        setPhase(answered !== null && answered.threadId === threadId ? answered.phase : { kind: "idle" });
    };

    const drop = () => {
        supersedeTake(ports);
        retryRef.current = null;
        captureRef.current = newCapture();
        setSaying(captureRef.current.id);
        setSending(null);
        setPhase({ kind: "idle" });
    };

    const attach = (source: PhotoSource) => {
        hush();
        setPicking(true);
        start(attachPhoto(ports, source).pipe(Effect.ensuring(Effect.sync(() => setPicking(false)))));
    };

    const sight = sightIn(settledPhase, threadId, sights, sending);

    const listenAgain = () => {
        start(startTake(ports));
    };

    const sendText = (text: string) => {
        const trimmed = text.trim();
        if (trimmed !== "") {
            start(sendFlow(ports, { capture: captureRef.current, chat, kind: "typed", takeId: null, text: trimmed }));
        }
    };

    const retry = () => {
        const attempt = retryRef.current;
        if (attempt) {
            start(sendFlow(ports, attempt));
        } else if (sending) {
            start(sendPhoto(ports, sending.photo, sending.chat));
        } else {
            start(startTake(ports));
        }
    };

    return {
        attach,
        cancel,
        drop,
        finish,
        heard,
        hush,
        level: transcript.level,
        listenAgain,
        partial: transcript.partial,
        preview:
            previewTake === null || settledPhase.kind !== "listening"
                ? null
                : (thread.find((turn) => turn.provisional && turn.takeId === previewTake && turn.proposed !== null) ??
                  null),
        phase: settledPhase,
        picking,
        retry,
        saying,
        sendText,
        sight,
        threadId,
        turns,
    };
}
