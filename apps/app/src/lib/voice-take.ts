import type { VoiceDraft, VoiceQuote } from "@outlayr/backend/confect/lib/voiceDraft";
import type { SpeakStatus, StreamSession } from "@outlayr/backend/confect/voiceEntry.spec";
import { api } from "@outlayr/backend/convex/_generated/api";
import { AI_CONSENT_VERSION } from "@outlayr/money/contract";
import * as Schema from "effect/Schema";

import { convexClient } from "./convex";
import { track } from "./launch-analytics";
import { microphoneAllowed, openMicrophone, openScribeStream, ScribeError, wavClip } from "./voice-capture";
import type { Microphone, ScribeStream } from "./voice-capture";
import { answerAt, judgeSilence, shouldPreview, startSilenceWatch, voiceTakeProperties } from "./voice-entry";
import type {
    PromptLedger,
    SilenceWatch,
    TurnAnswer,
    VoiceFailure,
    VoiceTakeMetrics,
    VoiceTakeProperties,
    VoiceTakeResult,
} from "./voice-entry";

export type { VoiceFailure } from "./voice-entry";

/** The fields the model has finished writing, shown before the draft can be saved. */
export interface ArrivingDraft {
    at: number;
    /** False while the date is still the default of today. */
    dated: boolean;
    draft: VoiceDraft;
    sent: PromptLedger;
}

export type VoicePhase =
    | { kind: "idle" }
    | { kind: "starting" }
    | { kind: "listening"; partial: string }
    | { arriving: ArrivingDraft | null; kind: "sending"; text: string | null }
    | {
          at: number;
          draft: VoiceDraft;
          heard: string;
          kind: "review";
          quotes: readonly VoiceQuote[];
          sent: PromptLedger;
      }
    | { heard: string | null; kind: "failed"; reason: VoiceFailure };

/** What the model is told about the ledger, read when a take is sent so it matches the books of that moment. */
export interface VoiceRequest {
    currency: string;
    language: string;
    ledger: PromptLedger;
    today: string;
}

const STREAM_TIMEOUT_MS = 10_000;
const SPEAK_TIMEOUT_MS = 25_000;
// A reused preview answers through the thread, so this covers a server call that died: its own parse limit is 10 s.
const DRAFT_TIMEOUT_MS = 12_000;

const FAILURE_FOR = {
    invalid: "provider",
    notConfigured: "notConfigured",
    notEntitled: "notEntitled",
    providerError: "provider",
    rateLimited: "rateLimited",
    unauthenticated: "unauthenticated",
    unclear: "silent",
} as const satisfies Record<Exclude<SpeakStatus, "ok">, VoiceFailure>;

class VoiceTimeoutError extends Schema.TaggedError<VoiceTimeoutError>()("VoiceTimeoutError", {
    message: Schema.String,
}) {}

function within<T>(promise: Promise<T>, ms: number): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_resolve, reject) => {
        timer = globalThis.setTimeout(
            () => reject(new VoiceTimeoutError({ message: "The request took too long." })),
            ms
        );
    });
    return Promise.race([promise, late]).finally(() => {
        if (timer !== undefined) {
            globalThis.clearTimeout(timer);
        }
    });
}

const offline = () => globalThis.navigator?.onLine === false;

export interface VoiceStreamReply {
    session: StreamSession | null;
    status: SpeakStatus;
    takeId?: string | null;
    threadId?: string | null;
    token: string | null;
}

export interface VoiceSpeakReply {
    order: number | null;
    status: SpeakStatus;
    transcript: string | null;
}

export interface VoiceTransport {
    /** Stays pending for good once `signal` aborts. */
    answer: (threadId: string, order: number, signal: AbortSignal) => Promise<TurnAnswer>;
    endThread: (threadId: string) => Promise<null>;
    openStream: (args: { threadId?: string }) => Promise<VoiceStreamReply>;
    previewText: (args: {
        request: VoiceRequest;
        takeId: string;
        threadId: string;
        transcript: string;
    }) => Promise<void>;
    speak: (args: {
        audio: ArrayBuffer;
        request: VoiceRequest;
        takeId: string | null;
        threadId: string;
    }) => Promise<VoiceSpeakReply>;
    speakText: (args: {
        request: VoiceRequest;
        takeId: string | null;
        threadId: string;
        transcript: string;
    }) => Promise<VoiceSpeakReply>;
    /** Reports the take's unfinished draft as its fields arrive. */
    watchArriving: (args: {
        onDraft: (draft: VoiceDraft) => void;
        signal: AbortSignal;
        takeId: string;
        threadId: string;
    }) => void;
}

const ledgerArgs = (request: VoiceRequest) => ({
    accounts: request.ledger.accounts,
    aiConsent: AI_CONSENT_VERSION,
    categoryTree: request.ledger.categoryTree,
    currency: request.currency,
    language: request.language,
    today: request.today,
});

const takeArgs = (takeId: string | null) => (takeId === null ? {} : { takeId });

export const convexVoiceTransport = (): VoiceTransport => ({
    answer: (threadId, order, signal) =>
        new Promise((resolve) => {
            const watch = convexClient().watchQuery(api.voiceEntry.turns, { threadId });
            const settle = () => {
                const turns = watch.localQueryResult();
                const answer = turns === undefined ? { kind: "pending" as const } : answerAt(turns, order);
                if (answer.kind === "pending") {
                    return false;
                }
                resolve(answer);
                return true;
            };
            if (settle()) {
                return;
            }
            const unsubscribe = watch.onUpdate(() => {
                if (settle()) {
                    stop();
                }
            });
            // Convex throws on a second unsubscribe, so the abort must not follow an answer.
            const stop = () => {
                signal.removeEventListener("abort", stop);
                unsubscribe();
            };
            signal.addEventListener("abort", stop);
        }),
    endThread: (threadId) => convexClient().mutation(api.voiceEntry.endThread, { threadId }),
    openStream: ({ threadId }) =>
        convexClient().action(
            api.voiceEntry.openStream,
            threadId === undefined ? { aiConsent: AI_CONSENT_VERSION } : { aiConsent: AI_CONSENT_VERSION, threadId }
        ),
    previewText: ({ request, takeId, threadId, transcript }) =>
        convexClient()
            .action(api.voiceEntry.previewText, {
                ...ledgerArgs(request),
                takeId,
                threadId,
                transcript,
            })
            .then(() => undefined),
    speak: ({ audio, request, takeId, threadId }) =>
        convexClient().action(api.voiceEntry.speak, {
            ...ledgerArgs(request),
            audio,
            ...takeArgs(takeId),
            threadId,
        }),
    speakText: ({ request, takeId, threadId, transcript }) =>
        convexClient().action(api.voiceEntry.speakText, {
            ...ledgerArgs(request),
            ...takeArgs(takeId),
            threadId,
            transcript,
        }),
    watchArriving: ({ onDraft, signal, takeId, threadId }) => {
        const watch = convexClient().watchQuery(api.voiceEntry.turns, { threadId });
        const stop = watch.onUpdate(() => {
            const turn = watch.localQueryResult()?.find((each) => each.takeId === takeId && !each.provisional);
            if (turn?.partial?.draft) {
                onDraft(turn.partial.draft);
            }
        });
        signal.addEventListener("abort", stop, { once: true });
    },
});

interface Take extends VoiceTakeMetrics {
    clip: Uint8Array[] | null;
    /** Aborted when the take ends, which closes its subscriptions. */
    ending: AbortController;
    heard: string | null;
    id: number;
    lastPreview: string | null;
    metricsEnded: boolean;
    previews: number;
    mic: Microphone | null;
    queued: Uint8Array[] | null;
    /** Settles once the stream session is known, or the take has failed without one. */
    ready: Promise<void>;
    stopped: boolean;
    stream: ScribeStream | null;
    takeId: string | null;
    watch: SilenceWatch | null;
}

const newTake = (id: number, at: number): Take => ({
    clip: [],
    endedBy: null,
    ending: new AbortController(),
    finishAt: null,
    firstWordsAt: null,
    heard: null,
    id,
    lastPreview: null,
    lastSpeechAt: null,
    listeningAt: null,
    metricsEnded: false,
    mic: null,
    path: "stream",
    previews: 0,
    queued: [],
    ready: Promise.resolve(),
    startedAt: at,
    stopped: false,
    stream: null,
    streamFailure: null,
    surface: "web",
    takeId: null,
    watch: null,
});

const emptyTake = (id: number): Take => ({
    ...newTake(id, 0),
    clip: null,
    metricsEnded: true,
    queued: null,
    stopped: true,
});

type SessionOutcome =
    | { kind: "failed"; reason: VoiceFailure }
    | { kind: "clip"; failure: VoiceTakeMetrics["streamFailure"] }
    | { kind: "stream"; token: string };

export interface VoiceTakeEnvironment {
    microphone?: typeof openMicrophone;
    microphoneAllowed?: () => Promise<boolean>;
    stream?: typeof openScribeStream;
    track?: (properties: VoiceTakeProperties) => void;
}

/**
 * One voice sheet's takes on one thread, as the phone's `useVoiceEntry` runs them: the microphone and stream
 * session open together, previews run while listening, and a stream failure falls back to the take's clip.
 */
export function createVoiceTake(
    transport: VoiceTransport,
    request: () => VoiceRequest,
    environment: VoiceTakeEnvironment = {}
) {
    const microphone = environment.microphone ?? openMicrophone;
    const allowed = environment.microphoneAllowed ?? microphoneAllowed;
    const streamOpen = environment.stream ?? openScribeStream;
    const trackTake =
        environment.track ?? ((properties: VoiceTakeProperties) => track({ event: "voice_take_ended", properties }));

    let phase: VoicePhase = { kind: "idle" };
    let threadId: string | null = null;
    let take: Take = emptyTake(0);
    const listeners = new Set<() => void>();

    const set = (next: VoicePhase) => {
        phase = next;
        for (const listener of listeners) {
            listener();
        }
    };
    const live = (mine: Take) => take.id === mine.id && !mine.stopped;

    const stopTake = (mine: Take) => {
        if (mine.stopped) {
            return;
        }
        mine.stopped = true;
        mine.watch = null;
        mine.ending.abort();
        mine.mic?.stop();
        mine.mic = null;
        mine.stream?.close();
        mine.stream = null;
        mine.clip = null;
        mine.queued = null;
    };

    const endMetrics = (mine: Take, result: VoiceTakeResult, at = Date.now()) => {
        if (mine.metricsEnded) {
            return;
        }
        mine.metricsEnded = true;
        trackTake(voiceTakeProperties(mine, result, at));
    };

    const fail = (mine: Take, reason: VoiceFailure, heard: string | null = mine.heard) => {
        if (!live(mine)) {
            return;
        }
        if (heard !== null) {
            mine.heard = heard;
        }
        stopTake(mine);
        endMetrics(mine, reason);
        set({ heard, kind: "failed", reason });
    };

    const dropThread = () => {
        const id = threadId;
        threadId = null;
        if (id !== null) {
            void transport.endThread(id).catch(() => undefined);
        }
    };

    const handleError = (mine: Take, error: Error) => {
        if (!live(mine)) {
            return;
        }
        if (error instanceof VoiceTimeoutError) {
            // The request may still land a draft on this thread, so a retry must not speak into it.
            dropThread();
            fail(mine, "timeout", mine.heard);
        } else if (error instanceof ScribeError) {
            fail(mine, error.reason, mine.heard);
        } else {
            fail(mine, offline() ? "offline" : "provider", mine.heard);
        }
    };

    const streamFailed = (mine: Take, error: ScribeError) => {
        if (!live(mine)) {
            return;
        }
        mine.streamFailure = error.reason;
        if (error.reason === "silent") {
            fail(mine, "silent");
            return;
        }
        mine.path = "clip";
        mine.stream = null;
        mine.queued = null;
    };

    const maybePreview = (mine: Take, text: string, probability: number | undefined) => {
        // Scribe can write a word into silence, so nothing is read before the microphone hears a voice.
        if (mine.takeId === null || threadId === null || mine.lastSpeechAt === null) {
            return;
        }
        if (!shouldPreview(text, probability, mine.lastPreview, mine.previews)) {
            return;
        }
        mine.lastPreview = text;
        mine.previews += 1;
        try {
            const sent = request();
            void transport
                .previewText({ request: sent, takeId: mine.takeId, threadId, transcript: text })
                .catch(() => undefined);
        } catch {
            // Previews are best-effort and must not interrupt listening.
        }
    };

    const hearPartial = (mine: Take, text: string, probability?: number) => {
        if (!live(mine)) {
            return;
        }
        if (text.trim() !== "" && mine.firstWordsAt === null) {
            mine.firstWordsAt = Date.now();
        }
        if (phase.kind !== "listening") {
            return;
        }
        set({ kind: "listening", partial: text });
        maybePreview(mine, text, probability);
    };

    const openSession = async (mine: Take, retried = false): Promise<SessionOutcome | null> => {
        const asked = threadId;
        const reply = await within(transport.openStream(asked === null ? {} : { threadId: asked }), STREAM_TIMEOUT_MS);
        if (!live(mine)) {
            if (
                asked === null &&
                reply.threadId &&
                (reply.status === "ok" || (reply.status === "providerError" && reply.takeId))
            ) {
                void transport.endThread(reply.threadId).catch(() => undefined);
            }
            return null;
        }
        if (reply.status === "invalid" && asked !== null && !retried) {
            // The server sweeps threads idle for an hour: reopen once on a fresh thread.
            dropThread();
            return openSession(mine, true);
        }
        if (reply.status === "providerError" && reply.takeId && reply.threadId) {
            const { takeId: nextTake, threadId: nextThread } = reply;
            threadId = nextThread;
            mine.takeId = nextTake;
            return { kind: "clip", failure: "provider" };
        }
        if (reply.status !== "ok") {
            if (reply.status === "providerError") {
                mine.streamFailure = "provider";
            }
            return { kind: "failed", reason: FAILURE_FOR[reply.status] };
        }
        if (!reply.threadId || reply.session === null) {
            return { kind: "failed", reason: "provider" };
        }
        const { takeId: nextTake, threadId: nextThread } = reply;
        threadId = nextThread;
        mine.takeId = nextTake ?? null;
        // The browser only speaks Scribe's socket; any other provider still reads the clip.
        if (reply.session.kind !== "elevenlabs") {
            return { kind: "clip", failure: null };
        }
        if (!nextTake || reply.token === null) {
            return { kind: "failed", reason: "provider" };
        }
        return { kind: "stream", token: reply.token };
    };

    const applySession = (mine: Take, outcome: SessionOutcome) => {
        if (!live(mine)) {
            return;
        }
        if (outcome.kind === "failed") {
            fail(mine, outcome.reason);
            return;
        }
        if (outcome.kind === "clip") {
            mine.path = "clip";
            mine.streamFailure = outcome.failure;
            mine.queued = null;
            return;
        }
        let stream: ScribeStream;
        try {
            stream = streamOpen({
                language: request().language,
                onError: (error) => streamFailed(mine, error),
                onPartial: (text, probability) => hearPartial(mine, text, probability),
                token: outcome.token,
            });
        } catch {
            streamFailed(mine, new ScribeError({ message: "The transcription socket failed.", reason: "offline" }));
            return;
        }
        mine.stream = stream;
        const { queued } = mine;
        mine.queued = null;
        if (queued !== null) {
            for (const chunk of queued) {
                stream.send(chunk);
            }
        }
    };

    const hearChunk = (mine: Take, pcm: Uint8Array, level: number) => {
        if (!live(mine)) {
            return;
        }
        if (mine.clip !== null) {
            mine.clip.push(pcm);
        }
        if (mine.queued === null) {
            mine.stream?.send(pcm);
        } else {
            mine.queued.push(pcm);
        }
        if (mine.watch === null) {
            return;
        }
        const judged = judgeSilence(mine.watch, level, Date.now());
        mine.watch = judged.watch;
        mine.lastSpeechAt = judged.watch.lastSpeechAt;
        if (judged.verdict === "keep") {
            return;
        }
        if (judged.verdict === "nothingSaid") {
            mine.endedBy = "silence";
            fail(mine, "silent");
            return;
        }
        finishTake(mine, judged.verdict === "tooLong" ? "limit" : "silence");
    };

    const sendRequest = async (
        mine: Take,
        mode: { kind: "text"; text: string } | { kind: "clip"; audio: ArrayBuffer }
    ) => {
        if (!live(mine)) {
            return;
        }
        const thread = threadId;
        if (thread === null) {
            fail(mine, "provider", mine.heard);
            return;
        }
        const sent = request();
        if (mine.takeId !== null) {
            transport.watchArriving({
                onDraft: (draft) => {
                    if (live(mine) && phase.kind === "sending") {
                        const dated = draft.date !== sent.today;
                        set({ ...phase, arriving: { at: Date.now(), dated, draft, sent: sent.ledger } });
                    }
                },
                signal: mine.ending.signal,
                takeId: mine.takeId,
                threadId: thread,
            });
        }
        const spoken = await within(
            mode.kind === "text"
                ? transport.speakText({
                      request: sent,
                      takeId: mine.takeId,
                      threadId: thread,
                      transcript: mode.text,
                  })
                : transport.speak({ audio: mode.audio, request: sent, takeId: mine.takeId, threadId: thread }),
            SPEAK_TIMEOUT_MS
        );
        if (!live(mine)) {
            return;
        }
        if (spoken.status === "invalid") {
            // Reopening to resend would count a second capture, so the next take starts on a fresh thread.
            dropThread();
            fail(mine, "provider", mode.kind === "text" ? mode.text : (spoken.transcript ?? mine.heard));
            return;
        }
        if (spoken.status !== "ok" || spoken.order === null) {
            const reason = spoken.status === "ok" ? "provider" : FAILURE_FOR[spoken.status];
            fail(mine, reason, mode.kind === "text" ? mode.text : (spoken.transcript ?? mine.heard));
            return;
        }
        if (mode.kind === "clip") {
            mine.heard = spoken.transcript ?? "";
            set({ arriving: null, ...phase, kind: "sending", text: mine.heard || null });
        }
        const answer = await within(transport.answer(thread, spoken.order, mine.ending.signal), DRAFT_TIMEOUT_MS);
        if (!live(mine)) {
            return;
        }
        if (answer.kind === "failed") {
            fail(mine, answer.reason, answer.transcript);
            return;
        }
        if (answer.kind !== "proposed") {
            fail(mine, "provider", mine.heard);
            return;
        }
        if (answer.proposed.draft === null) {
            fail(mine, "unclear", mine.heard);
            return;
        }
        const at = Date.now();
        stopTake(mine);
        endMetrics(mine, "drafted", at);
        set({
            at,
            draft: answer.proposed.draft,
            heard: mode.kind === "text" ? mode.text : (mine.heard ?? ""),
            kind: "review",
            quotes: answer.proposed.quotes ?? [],
            sent: sent.ledger,
        });
    };

    const finishTake = (mine: Take, endedBy: NonNullable<VoiceTakeMetrics["endedBy"]>) => {
        if (!live(mine) || phase.kind !== "listening" || mine.finishAt !== null) {
            return;
        }
        mine.finishAt = Date.now();
        mine.endedBy = endedBy;
        mine.lastSpeechAt = mine.watch?.lastSpeechAt ?? mine.lastSpeechAt;
        mine.watch = null;
        mine.mic?.stop();
        mine.mic = null;
        set({ arriving: null, kind: "sending", text: phase.partial || null });
        void (async () => {
            try {
                // A quick tap can beat the session, and a clip sent without its take would count a second capture.
                await mine.ready;
                if (!live(mine)) {
                    return;
                }
                const { stream } = mine;
                let said: string | null = null;
                if (stream !== null) {
                    try {
                        said = await stream.finish();
                    } catch (error) {
                        if (!(error instanceof ScribeError) || error.reason !== "silent") {
                            throw error;
                        }
                        fail(mine, "silent");
                        return;
                    }
                }
                if (!live(mine)) {
                    return;
                }
                stream?.close();
                mine.stream = null;
                if (said !== null) {
                    const text = said.trim();
                    if (text === "") {
                        fail(mine, "silent");
                        return;
                    }
                    mine.heard = text;
                    mine.clip = null;
                    mine.queued = null;
                    set({ arriving: null, kind: "sending", text });
                    await sendRequest(mine, { kind: "text", text });
                    return;
                }
                mine.path = "clip";
                const chunks = mine.clip;
                if (chunks === null || !live(mine)) {
                    return;
                }
                const audio = wavClip(chunks);
                mine.clip = null;
                await sendRequest(mine, { kind: "clip", audio });
            } catch (error) {
                handleError(mine, error instanceof Error ? error : new Error("The voice take failed."));
            }
        })();
    };

    const start = () => {
        const previous = take;
        stopTake(previous);
        endMetrics(previous, "cancelled");
        const mine = newTake(previous.id + 1, Date.now());
        take = mine;
        set({ kind: "starting" });
        const opening = (async () => {
            try {
                const opened = await microphone();
                if (!live(mine)) {
                    if (opened.ok) {
                        opened.mic.stop();
                    }
                    return;
                }
                if (!opened.ok) {
                    fail(mine, opened.reason);
                    return;
                }
                mine.mic = opened.mic;
                const at = Date.now();
                mine.listeningAt = at;
                mine.watch = startSilenceWatch(at);
                set({ kind: "listening", partial: "" });
                opened.mic.listen((pcm, level) => hearChunk(mine, pcm, level));
            } catch (error) {
                handleError(mine, error instanceof Error ? error : new Error("The voice take failed."));
            }
        })();
        mine.ready = (async () => {
            try {
                // Opening the session counts a capture, so a browser that still has to ask goes first.
                if (!(await allowed())) {
                    await opening;
                }
                if (!live(mine)) {
                    return;
                }
                const outcome = await openSession(mine);
                if (!live(mine) || outcome === null) {
                    return;
                }
                applySession(mine, outcome);
            } catch (error) {
                handleError(mine, error instanceof Error ? error : new Error("The voice take failed."));
            }
        })();
    };

    return {
        /** Ends the take and its microphone; the thread stays for a correction. */
        cancel: () => {
            const previous = take;
            stopTake(previous);
            endMetrics(previous, "cancelled");
            take = emptyTake(previous.id + 1);
            set({ kind: "idle" });
        },
        /** Closes the sheet: the take, the microphone and the server thread. */
        dispose: () => {
            const previous = take;
            stopTake(previous);
            endMetrics(previous, "cancelled");
            take = emptyTake(previous.id + 1);
            dropThread();
            phase = { kind: "idle" };
        },
        finish: () => finishTake(take, "tap"),
        /** A saved entry starts the next one on a fresh thread, so the model does not read it as a correction. */
        fresh: () => {
            dropThread();
            start();
        },
        snapshot: () => phase,
        start,
        subscribe: (listener: () => void) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
    };
}

export type VoiceTake = ReturnType<typeof createVoiceTake>;
