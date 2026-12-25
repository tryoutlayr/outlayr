import type { StreamSession } from "@outlayr/backend/confect/voiceEntry.spec";
import { File } from "expo-file-system";
import { useRef, useState } from "react";
import { AudioManager, AudioRecorder, FileFormat, FilePreset } from "react-native-audio-api";
import { useSharedValue } from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";

import { meterToLevel } from "@/domain/voice-entry";
import { useLatest, useOnUnmount, useTimers } from "@/lib/lifecycle";
import type { Cleanup } from "@/lib/lifecycle";
import { openAiProtocol } from "@/lib/realtime-openai";
import { scribeProtocol } from "@/lib/realtime-scribe";
import type { VoiceKeyterms } from "@/lib/realtime-scribe";
import { openTranscriptStream, TranscriptStreamError } from "@/lib/transcript-stream";
import type { TranscriptProtocol, TranscriptStream, TranscriptStreamOptions } from "@/lib/transcript-stream";

const CHUNK_MS = 100;
const PCM16_MAX = 32_767;
const MIC_RATE = 16_000;

export type RealtimeStart = "started" | "denied" | "failed";

interface RealtimeTranscriptOptions {
    keyterms: VoiceKeyterms;
    language: string;
    /** Every chunk, about ten a second, with the same 0..1 scale as `level`: feed `judgeSilence` from here. */
    onLevel?: (level: number, at: number) => void;
    onMicError: () => void;
    onPartial: (text: string, turnProbability?: number) => void;
    onStreamError: (error: TranscriptStreamError) => void;
}

export type Take =
    | { readonly kind: "transcript"; readonly text: string }
    | { readonly kind: "clip"; readonly audio: ArrayBuffer };

export interface RealtimeTranscript {
    /** The words heard so far, repainted at most once per animation frame. */
    partial: string;
    level: SharedValue<number>;
    /**
     * Permission, audio session and recorder, with file output on because the session kind is unknown yet.
     * `onAllowed` runs once the microphone may be used, before it opens.
     */
    open: (onAllowed: () => void) => Promise<RealtimeStart>;
    /** Tells an open recorder which protocol to speak, flushing everything it heard before this point. */
    attach: (session: StreamSession) => void;
    finish: () => Promise<Take>;
    cancel: () => void;
}

interface Signal {
    readonly promise: Promise<void>;
    readonly resolve: () => void;
}

interface Gate {
    resolve: (() => void) | null;
}

function signal(): Signal {
    const gate: Gate = { resolve: null };
    const promise = new Promise<void>((resolve) => {
        gate.resolve = resolve;
    });
    return { promise, resolve: () => gate.resolve?.() };
}

interface Session {
    recorder: AudioRecorder;
    starting: boolean;
    micFailed: boolean;
    stream: TranscriptStream | null;
    /** The protocol's rate once attached, the microphone's until then. */
    sampleRate: number;
    /** Chunks heard before `attach`; null once the session kind is known. */
    pending: Float32Array[] | null;
    /** Resolved by `attach` or `cancel`; `finish` waits so it can tell clip from stream. */
    attached: Signal;
    /** Resolved by `cancel` only, so a `finish` already talking to the stream can reject. */
    cancellation: Signal;
    cancelled: boolean;
}

/** Every take alive right now, so the shared audio session is only turned off once the last one lets go. */
const liveSessions = new Set<Session>();

let audioSessionQueue: Promise<unknown> = Promise.resolve();

// iOS can run a deactivation after a later activation unless the calls go out one at a time.
function queueAudioSession<A>(task: () => Promise<A>): Promise<A> {
    const next = audioSessionQueue.then(task);
    audioSessionQueue = next.catch(() => undefined);
    return next;
}

function createSession(recorder: AudioRecorder): Session {
    const session: Session = {
        attached: signal(),
        cancelled: false,
        cancellation: signal(),
        micFailed: false,
        pending: [],
        starting: false,
        recorder,
        sampleRate: MIC_RATE,
        stream: null,
    };
    liveSessions.add(session);
    return session;
}

function protocolFor(
    session: Exclude<StreamSession, { kind: "clip" }>,
    language: string,
    keyterms: VoiceKeyterms
): TranscriptProtocol {
    return session.kind === "elevenlabs"
        ? scribeProtocol({ keyterms, language, model: session.model, token: session.token })
        : openAiProtocol(session);
}

function resample(samples: Float32Array, from: number, to: number): Float32Array {
    if (from === to) {
        return samples;
    }
    const ratio = from / to;
    const out = new Float32Array(Math.floor(samples.length / ratio));
    for (let at = 0; at < out.length; at += 1) {
        const position = at * ratio;
        const low = Math.floor(position);
        const high = Math.min(low + 1, samples.length - 1);
        out[at] = (samples[low] ?? 0) + ((samples[high] ?? 0) - (samples[low] ?? 0)) * (position - low);
    }
    return out;
}

function toPcm16(samples: Float32Array) {
    const pcm = new Int16Array(samples.length);
    let energy = 0;
    for (let at = 0; at < samples.length; at += 1) {
        const clamped = Math.max(-1, Math.min(1, samples[at] ?? 0));
        energy += clamped * clamped;
        pcm[at] = Math.round(clamped * PCM16_MAX);
    }
    return { pcm: new Uint8Array(pcm.buffer), rms: Math.sqrt(energy / Math.max(1, samples.length)) };
}

async function openMicrophone(recorder: AudioRecorder, overtaken: () => boolean): Promise<boolean> {
    try {
        await queueAudioSession(() => AudioManager.setAudioSessionActivity(true));
        if (overtaken()) {
            return false;
        }
        const started = await recorder.start();
        return !overtaken() && started.status !== "error";
    } catch {
        return false;
    }
}

const fileOf = (path: string) => new File(path.startsWith("file://") ? path : `file://${path}`);

function discard(paths: readonly string[]) {
    for (const path of paths) {
        try {
            fileOf(path).delete();
        } catch {
            continue;
        }
    }
}

async function readClip(paths: readonly string[]): Promise<ArrayBuffer> {
    const [path] = paths;
    if (path === undefined) {
        throw new TranscriptStreamError({ message: "The recording was not saved.", reason: "provider" });
    }
    const bytes = await fileOf(path).bytes();
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

const cancelled = () => new TranscriptStreamError({ message: "The recording was cancelled.", reason: "provider" });

async function release(session: Session): Promise<readonly string[]> {
    try {
        // The recorder hands over its last partial buffer while stopping, so the listener stays until then.
        const stopped = session.recorder.isRecording() ? await session.recorder.stop() : null;
        return stopped?.status === "success" ? stopped.paths : [];
    } finally {
        session.recorder.clearOnAudioReady();
        session.recorder.clearOnError();
        liveSessions.delete(session);
        try {
            // Checked when the call runs, since a newer take may have started recording meanwhile.
            await queueAudioSession(async () => {
                if (liveSessions.size === 0) {
                    await AudioManager.setAudioSessionActivity(false);
                }
            });
        } catch {
            // Deactivation failing must not swallow the file paths or the finished transcript.
        }
    }
}

async function settle(session: Session, done: () => void): Promise<Take> {
    let paths: readonly string[] = [];
    try {
        // Stop the microphone before waiting on the stream, so it never records while the session is fetched.
        paths = await release(session);
        await session.attached.promise;
        if (session.cancelled) {
            throw cancelled();
        }
        if (session.micFailed) {
            throw new TranscriptStreamError({ message: "The microphone failed.", reason: "provider" });
        }
        const text =
            session.stream === null
                ? null
                : await Promise.race([session.stream.finish(), session.cancellation.promise.then((): null => null)]);
        if (session.cancelled) {
            throw cancelled();
        }
        return text === null ? { audio: await readClip(paths), kind: "clip" } : { kind: "transcript", text };
    } finally {
        discard(paths);
        session.stream?.close();
        done();
    }
}

// Outside the hook: the React Compiler skips a hook with branches inside a try.
function stream(
    session: Session,
    pending: readonly Float32Array[],
    protocolOf: () => TranscriptProtocol,
    { onError, onPartial }: TranscriptStreamOptions
): boolean {
    try {
        const protocol = protocolOf();
        const opened = openTranscriptStream(protocol, {
            onError: (error) => {
                if (!session.cancelled) {
                    onError(error);
                }
            },
            onPartial: (text, probability) => {
                if (!session.cancelled) {
                    onPartial(text, probability);
                }
            },
        });
        session.stream = opened;
        session.sampleRate = protocol.sampleRate;
        for (const samples of pending) {
            opened.send(toPcm16(resample(samples, MIC_RATE, protocol.sampleRate)).pcm);
        }
        return true;
    } catch {
        session.stream?.close();
        session.stream = null;
        return false;
    }
}

export function useRealtimeTranscript({
    keyterms,
    language,
    onMicError,
    onPartial,
    onStreamError,
    onLevel,
}: RealtimeTranscriptOptions): RealtimeTranscript {
    const [partial, setPartial] = useState("");
    const level = useSharedValue(0);
    const timers = useTimers();
    const sessionRef = useRef<Session | null>(null);
    /** A take already finishing but still waiting for `attach`, so `cancel` can reach it. */
    const finishingRef = useRef<Session | null>(null);
    /** Bumped by every open and cancel, so a start that a cancel overtook never opens the microphone. */
    const startsRef = useRef(0);
    const frameRef = useRef<Cleanup | null>(null);
    const latestPartial = useRef("");
    const onLevelRef = useLatest(onLevel);
    const onMicErrorRef = useLatest(onMicError);
    const onStreamErrorRef = useLatest(onStreamError);
    const onPartialRef = useLatest(onPartial);
    const keytermsRef = useLatest(keyterms);

    const paintPartial = (text: string) => {
        latestPartial.current = text;
        if (frameRef.current !== null) {
            return;
        }
        frameRef.current = timers.frame(() => {
            frameRef.current = null;
            setPartial(latestPartial.current);
        });
    };

    const reset = () => {
        if (frameRef.current !== null) {
            frameRef.current();
            frameRef.current = null;
        }
        latestPartial.current = "";
        setPartial("");
        level.set(0);
    };

    const standDown = (session: Session) => {
        if (session.cancelled) {
            return;
        }
        session.cancelled = true;
        session.cancellation.resolve();
        session.attached.resolve();
        session.stream?.close();
    };

    const cancel = () => {
        startsRef.current += 1;
        const session = sessionRef.current;
        sessionRef.current = null;
        reset();
        if (session) {
            standDown(session);
            // A pending start still owns the recorder until it can stop it and collect its paths.
            if (!session.starting) {
                void release(session)
                    .then(discard)
                    .catch(() => undefined);
            }
        }
        if (finishingRef.current) {
            standDown(finishingRef.current);
        }
    };

    const open = async (onAllowed: () => void): Promise<RealtimeStart> => {
        if (sessionRef.current) {
            return "failed";
        }
        startsRef.current += 1;
        const attempt = startsRef.current;
        const permission = await AudioManager.requestRecordingPermissions();
        if (permission !== "Granted") {
            return "denied";
        }
        onAllowed();
        if (attempt !== startsRef.current) {
            return "failed";
        }
        const recorder = new AudioRecorder();
        try {
            recorder.enableFileOutput({ channelCount: 1, format: FileFormat.M4A, preset: FilePreset.Low });
        } catch {
            return "failed";
        }
        const session = createSession(recorder);
        sessionRef.current = session;
        reset();

        recorder.onAudioReady(
            {
                bufferLength: (MIC_RATE * CHUNK_MS) / 1000,
                channelCount: 1,
                sampleRate: MIC_RATE,
            },
            ({ buffer }) => {
                const samples = resample(buffer.getChannelData(0), buffer.sampleRate, MIC_RATE);
                const { pcm, rms } = toPcm16(samples);
                if (sessionRef.current === session) {
                    const sample = meterToLevel(20 * Math.log10(rms));
                    level.set(sample);
                    onLevelRef.current?.(sample, Date.now());
                }
                if (session.pending !== null) {
                    session.pending.push(samples);
                    return;
                }
                if (session.stream === null) {
                    return;
                }
                session.stream.send(
                    session.sampleRate === MIC_RATE ? pcm : toPcm16(resample(samples, MIC_RATE, session.sampleRate)).pcm
                );
            }
        );
        recorder.onError(() => {
            session.micFailed = true;
            if (!session.starting && sessionRef.current === session) {
                onMicErrorRef.current();
            }
        });

        AudioManager.setSystemOptions({
            ios: { category: "playAndRecord", mode: "default", options: ["defaultToSpeaker", "allowBluetoothHFP"] },
        });
        const overtaken = () => attempt !== startsRef.current;
        session.starting = true;
        const opened = await openMicrophone(recorder, overtaken);
        session.starting = false;
        if (opened && !session.micFailed && !overtaken()) {
            return "started";
        }
        if (sessionRef.current === session) {
            cancel();
        } else {
            session.stream?.close();
            discard(await release(session));
        }
        return "failed";
    };

    const attach = (next: StreamSession) => {
        const session = sessionRef.current ?? finishingRef.current;
        if (session === null || session.pending === null || session.cancelled) {
            return;
        }
        if (next.kind === "clip") {
            session.pending = null;
            session.attached.resolve();
            return;
        }
        const { pending } = session;
        session.pending = null;
        const streaming = stream(session, pending, () => protocolFor(next, language, keytermsRef.current), {
            onError: (error) => onStreamErrorRef.current(error),
            onPartial: (text, probability) => {
                onPartialRef.current(text, probability);
                paintPartial(text);
            },
        });
        if (!streaming) {
            onStreamErrorRef.current(
                new TranscriptStreamError({ message: "Could not open the stream.", reason: "offline" })
            );
        }
        session.attached.resolve();
    };

    const finish = async (): Promise<Take> => {
        const session = sessionRef.current;
        if (session === null) {
            throw new TranscriptStreamError({ message: "Nothing is being recorded.", reason: "provider" });
        }
        sessionRef.current = null;
        finishingRef.current = session;
        return settle(session, () => {
            if (finishingRef.current === session) {
                finishingRef.current = null;
            }
            if (!session.cancelled && sessionRef.current === null) {
                reset();
            }
        });
    };

    useOnUnmount(cancel);

    return { attach, cancel, finish, level, open, partial };
}
