import type { VoiceDraft } from "@outlayr/backend/confect/lib/voiceDraft";
import { describe, expect, it, vi } from "vite-plus/test";

import type { openMicrophone, openScribeStream } from "./voice-capture";
import { ScribeError, wavClip } from "./voice-capture";
import type { VoiceTakeProperties } from "./voice-entry";
import { createVoiceTake } from "./voice-take";
import type { VoiceRequest, VoiceTransport } from "./voice-take";

const DRAFT: VoiceDraft = {
    accountName: "Chase",
    amount: 12,
    categoryName: "Food",
    currency: null,
    date: "2026-12-22",
    details: null,
    domain: null,
    income: false,
    kind: "entry",
    merchant: "Starbucks",
    recurrence: null,
};

const REQUEST: VoiceRequest = {
    currency: "USD",
    language: "en",
    ledger: { accounts: [], accountsOmitted: false, categoriesOmitted: false, categoryTree: [] },
    today: "2026-12-22",
};

describe("wavClip", () => {
    it("writes a 44-byte WAV header and averages sample pairs down to 8 kHz over the server cap", () => {
        const small = wavClip([new Uint8Array(new Int16Array([100, -100]).buffer)]);
        const smallView = new DataView(small);
        expect(small.byteLength).toBe(44 + 4);
        expect([...new Uint8Array(small, 0, 4)]).toEqual([82, 73, 70, 70]);
        expect([...new Uint8Array(small, 8, 4)]).toEqual([87, 65, 86, 69]);
        expect(smallView.getUint32(24, true)).toBe(16_000);
        expect(smallView.getUint32(40, true)).toBe(4);
        expect(smallView.getInt16(44, true)).toBe(100);

        const samples = new Int16Array(16_000 * 45).fill(0);
        samples[0] = 100;
        samples[1] = 300;
        const big = wavClip([new Uint8Array(samples.buffer)]);
        const bigView = new DataView(big);
        expect(big.byteLength).toBeLessThanOrEqual(900_000);
        expect(bigView.getUint32(24, true)).toBe(8000);
        expect(bigView.getUint32(40, true)).toBe(big.byteLength - 44);
        expect(bigView.getInt16(44, true)).toBe(200);
    });
});

function fakeTake(
    transportOverrides: Partial<VoiceTransport> = {},
    onTrack: (properties: VoiceTakeProperties) => void = () => undefined
) {
    let onChunk: ((pcm: Uint8Array, level: number) => void) | null = null;
    let streamOptions: Parameters<typeof openScribeStream>[0] | null = null;
    const microphone: typeof openMicrophone = async () => ({
        mic: {
            listen: (listener) => {
                onChunk = listener;
            },
            stop: () => undefined,
        },
        ok: true,
    });
    const stream: typeof openScribeStream = (options) => {
        streamOptions = options;
        return {
            close: () => undefined,
            finish: async () => null,
            send: () => undefined,
        };
    };
    const transport: VoiceTransport = {
        answer: async () => ({ kind: "proposed", proposed: { draft: DRAFT, quotes: [] } }),
        endThread: async () => null,
        openStream: async () => ({
            session: { kind: "elevenlabs", model: "scribe_v3_live", token: "token" },
            status: "ok",
            takeId: "credit",
            threadId: "thread",
            token: "token",
        }),
        previewText: async () => undefined,
        speak: async () => ({ order: 1, status: "ok", transcript: "coffee" }),
        speakText: async () => ({ order: 1, status: "ok", transcript: null }),
        watchArriving: () => () => undefined,
        ...transportOverrides,
    };
    const take = createVoiceTake(transport, () => REQUEST, {
        microphone,
        stream,
        track: onTrack,
    });
    return {
        onChunk: () => onChunk,
        start: async () => {
            take.start();
            await vi.waitFor(() => expect(onChunk).not.toBeNull());
            await vi.waitFor(() => expect(streamOptions).not.toBeNull());
        },
        streamOptions: () => streamOptions,
        take,
        transport,
    };
}

describe("createVoiceTake clip fallback", () => {
    it("keeps the counted take and sends the recorded audio when the stream fails", async () => {
        const tracks: VoiceTakeProperties[] = [];
        const clips: { audio: ArrayBuffer; takeId: string | null }[] = [];
        let sentText: string | null = null;
        const transport: Partial<VoiceTransport> = {
            speak: async ({ audio, takeId }) => {
                clips.push({ audio, takeId });
                return { order: 1, status: "ok", transcript: "coffee" };
            },
            speakText: async ({ transcript }) => {
                sentText = transcript;
                return { order: 1, status: "ok", transcript: null };
            },
        };
        const fake = fakeTake(transport, (properties) => tracks.push(properties));
        await fake.start();
        fake.streamOptions()?.onError(new ScribeError({ message: "closed", reason: "offline" }));
        const pcm = new Uint8Array(new Int16Array([100, -100]).buffer);
        fake.onChunk()?.(pcm, 0);
        fake.take.finish();
        await vi.waitFor(() => expect(fake.take.snapshot().kind).toBe("review"));

        const [clip] = clips;
        expect(sentText).toBeNull();
        expect(clip?.takeId).toBe("credit");
        expect([...new Uint8Array(clip?.audio ?? new ArrayBuffer(0), 0, 4)]).toEqual([82, 73, 70, 70]);
        expect(tracks).toHaveLength(1);
        expect(tracks[0]).toMatchObject({
            outcome: "drafted",
            path: "clip",
            stream_failure: "offline",
            surface: "web",
        });

        fake.take.dispose();
        expect(tracks).toHaveLength(1);
    });

    it("takes the clip path when openStream fails after counting the take", async () => {
        let clipTakeId: string | null = null;
        const transport: Partial<VoiceTransport> = {
            openStream: async () => ({
                session: null,
                status: "providerError",
                takeId: "credit",
                threadId: "thread",
                token: null,
            }),
            speak: async ({ takeId }) => {
                clipTakeId = takeId;
                return { order: 1, status: "ok", transcript: "coffee" };
            },
        };
        const fake = fakeTake(transport);
        fake.take.start();
        await vi.waitFor(() => expect(fake.onChunk()).not.toBeNull());
        fake.onChunk()?.(new Uint8Array(new Int16Array([100, -100]).buffer), 0);
        fake.take.finish();
        await vi.waitFor(() => expect(fake.take.snapshot().kind).toBe("review"));
        expect(clipTakeId).toBe("credit");
    });
});

describe("createVoiceTake start", () => {
    it("counts no capture when the browser refuses the microphone", async () => {
        let opened = 0;
        const take = createVoiceTake(
            {
                ...fakeTake().transport,
                openStream: async () => {
                    opened += 1;
                    throw new Error("The session must not open.");
                },
            },
            () => REQUEST,
            {
                microphone: async () => ({ ok: false, reason: "denied" }),
                microphoneAllowed: async () => false,
                track: () => undefined,
            }
        );
        take.start();
        await vi.waitFor(() => expect(take.snapshot()).toMatchObject({ kind: "failed", reason: "denied" }));
        await Promise.resolve();
        expect(opened).toBe(0);
    });
});

describe("createVoiceTake finish", () => {
    it("waits for a session still opening, so an early stop spends the take it already counted", async () => {
        const session = Promise.withResolvers<Awaited<ReturnType<VoiceTransport["openStream"]>>>();
        const takeIds: (string | null)[] = [];
        const fake = fakeTake({
            openStream: () => session.promise,
            speak: async ({ takeId }) => {
                takeIds.push(takeId);
                return { order: 1, status: "ok", transcript: "coffee" };
            },
        });
        fake.take.start();
        await vi.waitFor(() => expect(fake.onChunk()).not.toBeNull());
        fake.take.finish();
        session.resolve({
            session: { kind: "elevenlabs", model: "scribe_v3_live", token: "token" },
            status: "ok",
            takeId: "credit",
            threadId: "thread",
            token: "token",
        });
        await vi.waitFor(() => expect(fake.take.snapshot().kind).toBe("review"));
        expect(takeIds).toEqual(["credit"]);
    });
});

describe("createVoiceTake telemetry", () => {
    it("reports exactly one end event when the sheet closes mid-take", async () => {
        const tracks: VoiceTakeProperties[] = [];
        const fake = fakeTake({}, (properties) => tracks.push(properties));
        await fake.start();
        fake.take.dispose();
        expect(tracks).toHaveLength(1);
        expect(tracks[0]).toMatchObject({
            outcome: "cancelled",
            reason: null,
            ended_by: null,
            path: "stream",
            surface: "web",
        });
        fake.take.dispose();
        expect(tracks).toHaveLength(1);
    });
});
