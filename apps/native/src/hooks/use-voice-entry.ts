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

import { countCaptureFill } from "@/data/autolog-cap-core";
import {
    judgeSilence,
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
import { trackCapturesWall } from "@/hooks/use-usage-limits";
import { duringHandoff } from "@/lib/app-handoff";
import { VOICE_TURNS_QUERY, voiceThreadTransport } from "@/lib/cloud-ai";
import type {
    SpeakRefusal,
    SpeakRequest,
    ThreadTurn,
    VoiceDraft,
    VoiceQuote,
    VoiceThreadTransport,
} from "@/lib/cloud-ai";
import type { CloudError } from "@/lib/cloud-error";
import { useLatest, useOnMount, useLayoutMirror } from "@/lib/lifecycle";
import { researchClient } from "@/lib/posthog";
import { voiceKeyterms } from "@/lib/realtime-scribe";
import { TranscriptStreamError } from "@/lib/transcript-stream";
import { timedCaptureCommand, VOICE_SPEAK_TIMEOUT } from "@/state/capture-commands";
import { fromCommand, voidFlowCommand } from "@/state/entry-commands";
import { logged } from "@/state/entry-save";
import { useAtomCommand } from "@/state/use-atom-command";

const speakCommand = timedCaptureCommand<Effect.Success<ReturnType<VoiceThreadTransport["speakText"]>>, CloudError>({
    operation: "speak",
    timeout: VOICE_SPEAK_TIMEOUT,
});

const streamCommand = timedCaptureCommand<Effect.Success<ReturnType<VoiceThreadTransport["openStream"]>>, CloudError>({
    operation: "speak",
    timeout: VOICE_SPEAK_TIMEOUT,
});

export type { VoiceFailure } from "@/domain/voice-entry";

/** Longer than the server's own 10 s limit on a parse. */
const DRAFT_TIMEOUT = Duration.seconds(12);

export type VoicePhase<Context = unknown> =
    | { kind: "starting" }
    | { kind: "listening" }
    | { kind: "sending"; text: string | null }
    | { context: Context; kind: "thinking"; order: number; text: string }
    | { context: Context; draft: VoiceDraft; kind: "review"; order: number; quotes: readonly VoiceQuote[] }
    | { kind: "failed"; reason: VoiceFailure; transcript: string | null };

interface UseVoiceEntryArgs<Context> {
    context: Context;
    /** The subtag Scribe takes as `language_code`, like `es`. */
    language: string;
    pool?: CapturePool;
    zone?: LedgerZone;
    request: Omit<SpeakRequest, "audio" | "takeId" | "threadId" | "today">;
    surface: VoiceTakeMetrics["surface"];
    transport?: VoiceThreadTransport;
}

export interface UseVoiceEntryResult<Context> {
    cancel: () => void;
    finish: () => void;
    heard: string | null;
    level: SharedValue<number>;
    listenAgain: () => void;
    /** The words heard so far while listening. */
    partial: string;
    phase: VoicePhase<Context>;
    spoke: boolean;
    turns: VoiceTurn[];
    pending: ThreadTurn | undefined;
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

function settledPhaseOf<Context>(phase: VoicePhase<Context>, turns: readonly ThreadTurn[]): VoicePhase<Context> {
    if (phase.kind !== "thinking") {
        return phase;
    }
    const result = turnResult(turns.find(({ order }) => order === phase.order));
    return result?.kind === "review" ? { ...result, context: phase.context } : (result ?? phase);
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
        case "failed": {
            return phase.transcript;
        }
        default: {
            return null;
        }
    }
}

interface ActiveTake extends VoiceTakeMetrics {
    lastPreview: string | null;
    previews: number;
    takeId: string | null;
}

function endTake(ref: RefObject<ActiveTake | null>, result: "cancelled" | "drafted" | VoiceFailure) {
    const take = ref.current;
    if (take === null) {
        return;
    }
    ref.current = null;
    researchClient()?.capture("voice_take_ended", voiceTakeProperties(take, result, Date.now()));
}

interface VoicePorts<Context> {
    api: VoiceThreadTransport;
    activeRef: RefObject<ActiveTake | null>;
    latest: RefObject<{
        context: Context;
        request: UseVoiceEntryArgs<Context>["request"];
        zone: LedgerZone;
    }>;
    pool: CapturePool | undefined;
    setTakeId: (id: string | null) => void;
    surface: UseVoiceEntryArgs<Context>["surface"];
    setPhase: (phase: VoicePhase<Context>) => void;
    setSpoke: (spoke: boolean) => void;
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

const openTakeStream: <Context>(ports: VoicePorts<Context>, take: number) => Effect.Effect<StreamSession | null> =
    Effect.fn("VoiceEntry.openTakeStream")(function* openTakeStreamFor<Context>(
        ports: VoicePorts<Context>,
        take: number
    ) {
        const { api, speakAbortRef, takeRef, threadRef } = ports;
        const id = threadRef.current;
        if (take !== takeRef.current) {
            return null;
        }
        const controller = new AbortController();
        // A fresh thread may still need closing after cancellation, so wait for its id.
        if (id !== null) {
            speakAbortRef.current = controller;
        }
        const result = yield* fromCommand(streamCommand, {
            call: api.openStream(id === null ? {} : { threadId: id }),
            signal: controller.signal,
        }).pipe(Effect.exit);
        if (take !== takeRef.current || !ports.activeRef.current) {
            const opened = Exit.isSuccess(result) ? Option.getOrNull(result.value) : null;
            if (id === null && opened?.ok) {
                yield* api.end(opened.threadId).pipe(Effect.catchCause(() => Effect.void));
            }
            return null;
        }
        if (Exit.isFailure(result)) {
            fail(ports, take, "offline");
            return null;
        }
        const settled = Option.getOrNull(result.value);
        if (settled === null) {
            fail(ports, take, "timeout");
            return null;
        }
        if (settled.ok) {
            const active = ports.activeRef.current;
            threadRef.current = settled.threadId;
            ports.setThreadId(settled.threadId);
            active.takeId = settled.takeId;
            ports.setTakeId(settled.takeId);
            if (settled.session.kind === "clip") {
                active.path = "clip";
            }
            if (settled.providerFailed) {
                active.streamFailure = "provider";
            }
            return settled.session;
        }
        if (settled.reason === "invalid" && id !== null) {
            // The server sweeps threads idle for an hour: reopen once on a fresh thread.
            dropThread(ports);
            return yield* openTakeStream(ports, take);
        }
        if (settled.reason === "providerError") {
            ports.activeRef.current.streamFailure = "provider";
        }
        const reason = FAILURE_FOR[settled.reason];
        yield* trackCapturesWall(reason, ports.pool?.db);
        fail(ports, take, reason);
        return null;
    });

const sendTake = Effect.fn("VoiceEntry.sendTake")(function* sendTake<Context>(
    ports: VoicePorts<Context>,
    take: number,
    said: Take
) {
    const { api, latest, setPhase, speakAbortRef, takeRef } = ports;
    const id = ports.threadRef.current;
    const active = ports.activeRef.current;
    if (id === null || !active || take !== takeRef.current) {
        return;
    }
    const { context: sentContext, request: sentRequest, zone } = latest.current;
    const controller = new AbortController();
    speakAbortRef.current = controller;
    const request: Omit<SpeakRequest, "audio"> = {
        ...sentRequest,
        threadId: id,
        today: localIsoDate(yield* DateTime.nowAsDate, zone),
    };
    if (active.takeId !== null) {
        request.takeId = active.takeId;
    }
    const result = yield* fromCommand(speakCommand, {
        call:
            said.kind === "transcript"
                ? api.speakText({ ...request, transcript: said.text })
                : api.speak({ ...request, audio: said.audio }),
        signal: controller.signal,
    }).pipe(Effect.exit);
    if (take !== takeRef.current) {
        return;
    }
    if (Exit.isFailure(result)) {
        fail(ports, take, "offline");
        return;
    }
    const settled = Option.getOrNull(result.value);
    if (settled === null) {
        // The request may still land a draft on this thread, so a retry must not speak into it.
        dropThread(ports);
        fail(ports, take, "timeout");
        return;
    }
    if (settled.ok) {
        if (ports.pool !== undefined) {
            const at = yield* Clock.currentTimeMillis;
            yield* countCaptureFill(ports.pool.db, at).pipe(Effect.catchCause(() => Effect.void));
        }
        if (take !== takeRef.current) {
            return;
        }
        const text = said.kind === "transcript" ? said.text : (settled.transcript ?? "");
        setPhase({ context: sentContext, kind: "thinking", order: settled.order, text });
        // A reused preview answers through the thread, so if its server call died nothing else would end the wait.
        yield* Effect.sleep(DRAFT_TIMEOUT);
        if (take === takeRef.current && ports.activeRef.current === active) {
            dropThread(ports);
            fail(ports, take, "timeout", text);
        }
        return;
    }
    if (settled.reason === "invalid") {
        // Reopening to resend would count a second capture, so the next take starts on a fresh thread instead.
        dropThread(ports);
    }
    const reason = FAILURE_FOR[settled.reason];
    yield* trackCapturesWall(reason, ports.pool?.db);
    fail(ports, take, reason, settled.transcript);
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
        fail(ports, take, finished.reason);
        return;
    }
    const { said } = finished;
    if (said.kind === "transcript" && said.text === "") {
        fail(ports, take, "silent");
        return;
    }
    if (said.kind === "transcript") {
        setPhase({ kind: "sending", text: said.text });
    }
    yield* sendTake(ports, take, said);
});

function hearLevel<Context>(ports: VoicePorts<Context>, sample: number, at: number) {
    const { setSpoke, start, takeRef, watchRef } = ports;
    const watch = watchRef.current;
    if (watch === null) {
        return;
    }
    const judged = judgeSilence(watch, sample, at);
    if (watch.lastSpeechAt === null && judged.watch.lastSpeechAt !== null) {
        setSpoke(true);
    }
    watchRef.current = judged.watch;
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

function hearPartial<Context>(ports: VoicePorts<Context>, text: string, probability?: number) {
    const active = ports.activeRef.current;
    const threadId = ports.threadRef.current;
    if (!active || !text.trim()) {
        return;
    }
    active.firstWordsAt ??= Date.now();
    if (
        // Scribe can write a word into silence, so nothing is read before the microphone hears a voice.
        ports.watchRef.current?.lastSpeechAt == null ||
        !threadId ||
        !active.takeId ||
        !shouldPreview(text, probability, active.lastPreview, active.previews)
    ) {
        return;
    }
    active.lastPreview = text;
    active.previews += 1;
    const { request, zone } = ports.latest.current;
    const args = {
        ...request,
        threadId,
        takeId: active.takeId,
        today: localIsoDate(new Date(), zone),
        transcript: text,
    };
    ports.start(ports.api.previewText(args).pipe(Effect.catchCause(() => Effect.void)));
}

function streamFailed<Context>(ports: VoicePorts<Context>, error: TranscriptStreamError) {
    const active = ports.activeRef.current;
    if (!active) {
        return;
    }
    active.streamFailure = error.reason;
    if (error.reason !== "silent") {
        active.path = "clip";
    } else if (ports.watchRef.current) {
        fail(ports, ports.takeRef.current, "silent");
        supersedeTake(ports);
    }
}

const startTake = Effect.fn("VoiceEntry.startTake")(function* startTake<Context>(ports: VoicePorts<Context>) {
    const { setPhase, setSpoke, takeRef, transcriptRef, watchRef } = ports;
    const startedAt = yield* Clock.currentTimeMillis;
    supersedeTake(ports);
    ports.setTakeId(null);
    ports.activeRef.current = {
        startedAt,
        listeningAt: null,
        firstWordsAt: null,
        lastSpeechAt: null,
        finishAt: null,
        endedBy: null,
        path: "stream",
        streamFailure: null,
        previews: 0,
        lastPreview: null,
        takeId: null,
        surface: ports.surface,
    };
    if (ports.pool?.full) {
        fail(ports, takeRef.current, "notEntitled");
        ports.pool.openPaywall();
        return;
    }
    const take = takeRef.current;
    setPhase({ kind: "starting" });
    // Opening the stream counts a capture, so it waits for a permission the person can still refuse.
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
                setSpoke(false);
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
    context,
    language,
    pool,
    request,
    surface,
    zone = DEVICE_ZONE,
    transport,
}: UseVoiceEntryArgs<Context>): UseVoiceEntryResult<Context> {
    const [phase, setPhase] = useState<VoicePhase<Context>>({ kind: "starting" });
    const [threadId, setThreadId] = useState<string | null>(null);
    const [spoke, setSpoke] = useState(false);
    /** Bumped by every cancel/listenAgain so a stop racing a start cannot land on the wrong take. */
    const takeRef = useRef(0);
    const watchRef = useRef<SilenceWatch | null>(null);
    const threadRef = useRef<string | null>(null);
    const [takeId, setTakeId] = useState<string | null>(null);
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
            fail(current, current.takeRef.current, "provider");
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

    const latest = useLatest({ context, request, zone });

    const ports: VoicePorts<Context> = {
        api,
        activeRef,
        latest,
        pool,
        setTakeId,
        surface,
        setPhase,
        setSpoke,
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
                start(startTake(ports));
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
    }

    useLayoutMirror([settledPhase], () => {
        if (settledPhase.kind === "review" || settledPhase.kind === "failed") {
            endTake(activeRef, settledPhase.kind === "review" ? "drafted" : settledPhase.reason);
        }
    });

    const turns = voiceTurnsOf(thread);
    const pending =
        phase.kind === "thinking"
            ? thread.find((turn) => turn.order === phase.order)
            : thread.find((turn) => turn.takeId === takeId);

    const heard = heardIn(settledPhase, thread);

    const finish = () => {
        if (phase.kind === "listening") {
            start(finishTake(ports, takeRef.current, "tap"));
        }
    };

    const cancel = () => {
        supersedeTake(ports);
    };

    const listenAgain = () => {
        start(startTake(ports));
    };

    return {
        cancel,
        finish,
        heard,
        level: transcript.level,
        listenAgain,
        partial: transcript.partial,
        phase: settledPhase,
        pending,
        spoke,
        turns,
    };
}
