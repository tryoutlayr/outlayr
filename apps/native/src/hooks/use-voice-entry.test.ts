// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { readAutologUsage, writeAutologAccess } from "@/data/autolog-cap-core";
import { updateEntries } from "@/data/automatic-entries-core";
import { migratedDatabase } from "@/db/test-database";
import { monthUsage } from "@/domain/autolog-cap";
import { acknowledgeEntries, switchEntries } from "@/domain/automatic-entries";
import type { CapturePool } from "@/hooks/use-capture-pool";
import type { RealtimeStart, Take } from "@/hooks/use-realtime-transcript";
import type { SpeakOutcome, ThreadTurn, VoiceThreadTransport } from "@/lib/cloud-ai";
import { CloudError } from "@/lib/cloud-error";

import { useVoiceEntry } from "./use-voice-entry";

let turns: readonly ThreadTurn[] = [];

const transcript = {
    attach: vi.fn(),
    cancel: vi.fn(),
    finish: vi.fn<() => Promise<Take>>(),
    level: { value: 0 },
    open: vi.fn<(onAllowed: () => void) => Promise<RealtimeStart>>(),
    partial: "",
};

vi.mock("@/hooks/use-realtime-transcript", () => ({
    useRealtimeTranscript: () => transcript,
}));

vi.mock("convex/react", () => ({
    useQueries: () => ({ turns }),
}));

vi.mock("@/hooks/use-receipt-scan", () => ({
    libraryPick: () => Effect.succeed([{ height: 4000, uri: "file:///cache/receipt.jpg", width: 3000 }]),
    photosFrom: (picked: unknown) => picked,
}));

const media = vi.hoisted(() => ({ prepared: Promise.resolve({ bytes: new ArrayBuffer(8) }) }));

const recovered = vi.hoisted(() => ({ photos: null as object[] | null }));

vi.mock("@/lib/pending-pick", () => ({ pendingPick: () => Effect.sync(() => recovered.photos) }));

vi.mock("@/lib/cloud-ai", () => ({
    VOICE_TURNS_QUERY: {},
    voiceThreadTransport: () => {
        throw new Error("The test passes its own transport");
    },
}));

vi.mock("@/state/entry-commands", () => ({
    entryMedia: { prepareReceiptImage: () => Effect.promise(() => media.prepared) },
    fromCommand: (_command: unknown, input: { call: Effect.Effect<SpeakOutcome, CloudError>; signal: AbortSignal }) =>
        input.call.pipe(Effect.map((value) => Option.some(value))),
    voidFlowCommand: {},
}));

vi.mock("@/state/use-atom-command", () => ({
    useAtomCommand: () => (flow: Effect.Effect<void>) => {
        void Effect.runPromise(flow);
        return Promise.resolve();
    },
}));

const REQUEST = { accounts: [], categoryTree: [], currency: "USD", language: "en" };

function deferred<T>() {
    let finish!: (value: T) => void;
    const promise = new Promise<T>((resolve) => {
        finish = resolve;
    });
    return { promise, resolve: finish };
}

const OPENED = {
    ok: true as const,
    session: { kind: "elevenlabs" as const, model: "scribe", token: "token" },
    takeId: "take-1",
    threadId: "thread-1",
};
const OK: SpeakOutcome = { ok: true, order: 1, transcript: null };
const ANSWERED: ThreadTurn = { order: 1, proposed: { draft: null, miss: "amount" }, said: "quince" };

function makeTransport(overrides: Partial<VoiceThreadTransport> = {}): VoiceThreadTransport {
    return {
        end: vi.fn(() => Effect.succeed(null)),
        hear: vi.fn(() => Effect.succeed({ ok: true as const, transcript: "quince" })),
        look: vi.fn(() => Effect.succeed(OK)),
        openStream: vi.fn(() => Effect.succeed(OPENED)),
        previewText: vi.fn(() => Effect.void),
        speak: vi.fn(() => Effect.succeed(OK)),
        speakText: vi.fn(() => Effect.succeed(OK)),
        start: vi.fn(() => Effect.succeed({ ok: true as const, threadId: "thread-1" })),
        ...overrides,
    };
}

function mount(transport: VoiceThreadTransport, pool?: CapturePool, waits = false, dictate = false) {
    return renderHook(() =>
        useVoiceEntry({
            context: { currency: "USD" },
            language: "en",
            pool,
            request: dictate ? { ...REQUEST, dictate } : REQUEST,
            transport,
            waits,
        })
    );
}

beforeEach(() => {
    turns = [];
    recovered.photos = null;
    media.prepared = Promise.resolve({ bytes: new ArrayBuffer(8) });
    transcript.attach.mockClear();
    transcript.cancel.mockClear();
    transcript.finish.mockReset();
    transcript.open.mockReset().mockImplementation(async (onAllowed) => {
        onAllowed();
        return "started";
    });
    transcript.partial = "";
});

describe("what is on its way to a chat", () => {
    it("never reaches it once the person stops it", async () => {
        const hearing = deferred<{ ok: true; transcript: string }>();
        const deliver = vi.fn();
        const transport = makeTransport({ hear: vi.fn(() => Effect.promise(() => hearing.promise)) });
        transcript.finish.mockResolvedValue({ audio: new ArrayBuffer(8), kind: "clip" });
        const { result } = renderHook(() =>
            useVoiceEntry({
                chat: { deliver, id: "chat" },
                context: { currency: "USD" },
                language: "en",
                request: REQUEST,
                transport,
            })
        );
        await waitFor(() => expect(result.current.phase.kind).toBe("listening"));
        await act(async () => {
            result.current.finish();
        });
        await waitFor(() => expect(transport.hear).toHaveBeenCalledOnce());
        const { saying } = result.current;

        act(() => result.current.drop());
        expect(result.current.phase.kind).toBe("idle");
        expect(result.current.saying).not.toBe(saying);
        await act(async () => {
            hearing.resolve({ ok: true, transcript: "coffee" });
        });
        expect(deliver).not.toHaveBeenCalled();
    });

    function mountIn(transport: VoiceThreadTransport, waits: boolean) {
        const [first, second] = [vi.fn(), vi.fn()];
        const { result, rerender } = renderHook(
            ({ deliver, id }) =>
                useVoiceEntry({
                    chat: { deliver, id },
                    context: { currency: "USD" },
                    language: "en",
                    request: REQUEST,
                    transport,
                    waits,
                }),
            { initialProps: { deliver: first, id: "first" } }
        );
        return { first, openSecond: () => rerender({ deliver: second, id: "second" }), result, second };
    }

    it("reaches the chat it was said in, though another one opened while its words were read", async () => {
        const hearing = deferred<{ ok: true; transcript: string }>();
        const transport = makeTransport({ hear: vi.fn(() => Effect.promise(() => hearing.promise)) });
        transcript.finish.mockResolvedValue({ audio: new ArrayBuffer(8), kind: "clip" });
        const { first, openSecond, result, second } = mountIn(transport, false);
        await waitFor(() => expect(result.current.phase.kind).toBe("listening"));
        await act(async () => {
            result.current.finish();
        });
        await waitFor(() => expect(transport.hear).toHaveBeenCalledOnce());
        openSecond();
        await act(async () => {
            hearing.resolve({ ok: true, transcript: "coffee" });
        });
        await waitFor(() => expect(first).toHaveBeenCalledOnce());
        expect(second).not.toHaveBeenCalled();
    });

    it("reaches the chat it was said in, though another one opened while the recording closed", async () => {
        const closing = deferred<Take>();
        transcript.finish.mockReturnValue(closing.promise);
        const { first, openSecond, result, second } = mountIn(makeTransport(), false);
        await waitFor(() => expect(result.current.phase.kind).toBe("listening"));
        await act(async () => {
            result.current.finish();
        });
        openSecond();
        await act(async () => {
            closing.resolve({ kind: "transcript", text: "coffee" });
        });
        await waitFor(() => expect(first).toHaveBeenCalledOnce());
        expect(second).not.toHaveBeenCalled();
    });

    it("reaches the chat a photo was attached in, though another one opened while it was prepared", async () => {
        const preparing = deferred<{ bytes: ArrayBuffer }>();
        media.prepared = preparing.promise;
        const { first, openSecond, result, second } = mountIn(makeTransport(), true);
        await act(async () => {
            result.current.attach("library");
        });
        await waitFor(() => expect(result.current.phase.kind).toBe("sending"));
        openSecond();
        await act(async () => {
            preparing.resolve({ bytes: new ArrayBuffer(8) });
        });
        await waitFor(() => expect(first).toHaveBeenCalledOnce());
        expect(second).not.toHaveBeenCalled();
    });
});

describe("useVoiceEntry", () => {
    it("keeps Say more on one capture without adding a device charge to the server result", async () => {
        const db = migratedDatabase();
        await Effect.runPromise(writeAutologAccess(db, "free"));
        const pool = { db, full: false, openPaywall: vi.fn() };
        const ids = new Set<string>();
        const transport = makeTransport({
            speakText: ({ captureId }) => {
                ids.add(captureId);
                return Effect.succeed({ ...OK, order: turns.length + 1 });
            },
        });
        transcript.finish.mockResolvedValue({ kind: "transcript", text: "coffee" });
        const { result, rerender } = mount(transport, pool, false, true);
        for (const order of [1, 2]) {
            await waitFor(() => expect(result.current.phase.kind).toBe("listening"));
            await act(async () => {
                result.current.finish();
            });
            await waitFor(() => expect(result.current.phase.kind).toBe("thinking"));
            turns = [...turns, { ...ANSWERED, order }];
            rerender();
            await waitFor(() => expect(result.current.phase.kind).toBe("missed"));
            if (order === 1) {
                pool.full = true;
                await act(async () => {
                    result.current.listenAgain();
                });
            }
        }
        const now = Date.now();
        await Effect.runPromise(
            updateEntries(db, (state) =>
                acknowledgeEntries(
                    switchEntries(state, "owner"),
                    { accountId: "owner", operations: [] },
                    { used: ids.size, startsAt: now - 60_000, resetsAt: now + 60_000, timeZone: "UTC" }
                )
            )
        );
        const usage = await Effect.runPromise(readAutologUsage(db, now));
        expect(monthUsage(usage, now).used).toBe(1);
    });

    it("cancels an open spoken take when typed text is sent and ignores the old take's late answer", async () => {
        const oldSpeak = deferred<SpeakOutcome>();
        const transport = makeTransport({
            speakText: vi
                .fn()
                .mockReturnValueOnce(Effect.promise(() => oldSpeak.promise))
                .mockReturnValueOnce(Effect.succeed({ ok: true as const, order: 1, transcript: "corrige quince" })),
        });
        transcript.finish.mockResolvedValue({ kind: "transcript", text: "gasto de ayer" });

        const { result } = await mount(transport);
        await waitFor(() => expect(result.current.phase.kind).toBe("listening"));

        await act(async () => {
            result.current.finish();
        });
        await waitFor(() => expect(transport.speakText).toHaveBeenCalledOnce());

        await act(async () => {
            result.current.sendText("corrige quince");
        });
        await waitFor(() => expect(result.current.phase).toMatchObject({ kind: "thinking", text: "corrige quince" }));

        expect(transcript.cancel).toHaveBeenCalledWith();
        const [spoken, typed] = vi.mocked(transport.speakText).mock.calls.map(([request]) => request);
        expect(typed).toMatchObject({ threadId: "thread-1", transcript: "corrige quince" });
        // Typing over an unanswered take is still one request, so the server must count it once.
        expect(typed?.captureId).toBe(spoken?.captureId);
        expect(transport.start).not.toHaveBeenCalled();

        await act(async () => {
            oldSpeak.resolve({ ok: true, order: 0, transcript: "gasto de ayer" });
            await oldSpeak.promise;
        });
        expect(result.current.phase).toMatchObject({ kind: "thinking", text: "corrige quince" });
    });

    it("closes the mic when someone starts writing, back to the answer they were correcting", async () => {
        const { result, rerender } = mount(makeTransport());
        await waitFor(() => expect(result.current.phase.kind).toBe("listening"));

        act(() => result.current.hush());
        expect(result.current.phase).toStrictEqual({ kind: "idle" });
        expect(transcript.cancel).toHaveBeenCalledWith();

        await act(async () => {
            result.current.sendText("quince");
        });
        turns = [ANSWERED];
        rerender();
        const answer = result.current.phase;
        expect(answer.kind).toBe("missed");

        await act(async () => {
            result.current.listenAgain();
        });
        await waitFor(() => expect(result.current.phase.kind).toBe("listening"));
        act(() => result.current.hush());
        expect(result.current.phase).toBe(answer);
    });

    it("retries an offline spoken request with the same words and thread, without reopening the mic", async () => {
        const offline = new CloudError({ cause: new Error("offline"), kind: "action", path: "voice" });
        const transport = makeTransport({
            speakText: vi
                .fn()
                .mockReturnValueOnce(Effect.fail(offline))
                .mockReturnValueOnce(
                    Effect.succeed({ ok: true as const, order: 0, transcript: "quince en Farmatodo" })
                ),
        });
        transcript.finish.mockResolvedValue({ kind: "transcript", text: "quince en Farmatodo" });

        const { result } = await mount(transport);
        await waitFor(() => expect(result.current.phase.kind).toBe("listening"));
        await act(async () => {
            result.current.finish();
        });
        await waitFor(() =>
            expect(result.current.phase).toMatchObject({
                kind: "failed",
                reason: "offline",
                transcript: "quince en Farmatodo",
            })
        );

        await act(async () => {
            result.current.retry();
        });
        await waitFor(() => expect(result.current.phase.kind).toBe("thinking"));

        const speakText = vi.mocked(transport.speakText);
        expect(speakText).toHaveBeenCalledTimes(2);
        const [first, second] = speakText.mock.calls.map(([request]) => request);
        expect(second).toMatchObject({ threadId: "thread-1", transcript: "quince en Farmatodo" });
        // The lost call may have spent the take's credit, so the retry pays with the capture's name.
        expect(first?.takeId).toBe("take-1");
        expect(second?.takeId).toBeUndefined();
        expect(second?.captureId).toBe(first?.captureId);
        expect(transcript.open).toHaveBeenCalledOnce();
        expect(transport.openStream).toHaveBeenCalledOnce();
    });

    it("spends no capture when it opens waiting, until something is asked", async () => {
        const transport = makeTransport();
        const { result } = mount(transport, undefined, true);
        // The way back from Android's camera is read before the mic would open.
        await act(async () => {
            await new Promise((resolve) => {
                setTimeout(resolve, 20);
            });
        });
        expect(result.current.phase.kind).toBe("idle");
        expect(transport.openStream).not.toHaveBeenCalled();
        await act(async () => {
            result.current.listenAgain();
        });
        await waitFor(() => expect(result.current.phase.kind).toBe("listening"));
    });

    it("names a new capture once a request is answered, and keeps the name through a retry", async () => {
        const offline = new CloudError({ cause: new Error("offline"), kind: "action", path: "voice" });
        const transport = makeTransport({
            speakText: vi.fn().mockReturnValue(Effect.succeed(OK)).mockReturnValueOnce(Effect.fail(offline)),
        });
        const { rerender, result } = mount(transport);
        await waitFor(() => expect(result.current.phase.kind).toBe("listening"));
        await act(async () => {
            result.current.sendText("quince");
        });
        await waitFor(() => expect(result.current.phase.kind).toBe("failed"));
        await act(async () => {
            result.current.retry();
        });
        await waitFor(() => expect(result.current.phase.kind).toBe("thinking"));
        turns = [ANSWERED];
        rerender();
        await waitFor(() => expect(result.current.phase.kind).toBe("missed"));
        await act(async () => {
            result.current.sendText("veinte");
        });
        await waitFor(() => expect(transport.speakText).toHaveBeenCalledTimes(3));

        const opened = vi.mocked(transport.openStream).mock.calls[0]?.[0].captureId;
        const [failed, retried, next] = vi.mocked(transport.speakText).mock.calls.map(([request]) => request.captureId);
        expect([failed, retried]).toStrictEqual([opened, opened]);
        expect(next).not.toBe(opened);
    });

    it("retries words whose answer was lost, even when the pool filled up meanwhile", async () => {
        const db = migratedDatabase();
        const pool = { db, full: false, openPaywall: vi.fn() };
        const offline = new CloudError({ cause: new Error("offline"), kind: "action", path: "voice" });
        const transport = makeTransport({
            openStream: vi.fn().mockReturnValue(Effect.fail(offline)),
            speakText: vi.fn().mockReturnValue(Effect.succeed(OK)).mockReturnValueOnce(Effect.fail(offline)),
        });
        const { rerender, result } = mount(transport, pool);
        await waitFor(() => expect(result.current.phase.kind).toBe("failed"));
        await act(async () => {
            result.current.sendText("quince");
        });
        await waitFor(() => expect(transport.speakText).toHaveBeenCalledOnce());
        await waitFor(() => expect(result.current.phase.kind).toBe("failed"));
        pool.full = true;
        rerender();

        await act(async () => {
            result.current.retry();
        });
        await waitFor(() => expect(result.current.phase.kind).toBe("thinking"));
        expect(pool.openPaywall).not.toHaveBeenCalled();
    });

    it("sends typed words to the paywall once the month's captures are used, unless the mic already paid", async () => {
        const db = migratedDatabase();
        const pool = { db, full: false, openPaywall: vi.fn() };
        const transport = makeTransport();
        const { rerender, result } = mount(transport, pool);
        await waitFor(() => expect(result.current.phase.kind).toBe("listening"));
        pool.full = true;
        rerender();

        await act(async () => {
            result.current.sendText("quince");
        });
        await waitFor(() => expect(result.current.phase.kind).toBe("thinking"));
        expect(pool.openPaywall).not.toHaveBeenCalled();
        turns = [ANSWERED];
        rerender();
        await waitFor(() => expect(result.current.phase.kind).toBe("missed"));

        await act(async () => {
            result.current.sendText("veinte");
        });
        await waitFor(() =>
            expect(result.current.phase).toStrictEqual({ kind: "failed", reason: "notEntitled", transcript: "veinte" })
        );
        expect(pool.openPaywall).toHaveBeenCalledOnce();
        expect(transport.speakText).toHaveBeenCalledOnce();
    });

    it("names the answer being corrected, and keeps the capture when a pending correction is hushed", async () => {
        const transport = makeTransport({
            speakText: vi
                .fn()
                .mockReturnValueOnce(Effect.succeed(OK))
                .mockReturnValue(Effect.succeed({ ok: true as const, order: 2, transcript: null })),
        });
        const { rerender, result } = mount(transport);
        await waitFor(() => expect(result.current.phase.kind).toBe("listening"));
        await act(async () => {
            result.current.sendText("gasté en Farmatodo");
        });
        turns = [ANSWERED];
        rerender();
        await waitFor(() => expect(result.current.phase.kind).toBe("missed"));

        await act(async () => {
            result.current.sendText("quince");
        });
        await waitFor(() => expect(result.current.phase).toMatchObject({ kind: "thinking", order: 2 }));
        await act(async () => {
            result.current.listenAgain();
        });
        await waitFor(() => expect(result.current.phase.kind).toBe("listening"));
        act(() => result.current.hush());
        await act(async () => {
            result.current.sendText("veinte");
        });
        await waitFor(() => expect(transport.speakText).toHaveBeenCalledTimes(3));

        const [first, second, third] = vi.mocked(transport.speakText).mock.calls.map(([request]) => request);
        expect([first?.after, second?.after, third?.after]).toStrictEqual([-1, 1, 1]);
        expect(third?.card).toBe(-1);
        expect(second?.captureId).not.toBe(first?.captureId);
        expect(third?.captureId).toBe(second?.captureId);
    });

    it("resends a photo under the capture it was counted on, and knows which answer came from it", async () => {
        const transport = makeTransport({
            look: vi
                .fn<VoiceThreadTransport["look"]>()
                .mockReturnValueOnce(
                    Effect.fail(new CloudError({ cause: new Error("offline"), kind: "action", path: "look" }))
                )
                .mockReturnValueOnce(Effect.succeed({ ok: false, reason: "providerError", transcript: null }))
                .mockReturnValue(Effect.succeed(OK)),
            speakText: vi.fn(() => Effect.succeed({ ...OK, order: 2 })),
        });
        const { rerender, result } = mount(transport);
        await waitFor(() => expect(result.current.phase.kind).toBe("listening"));
        await act(async () => {
            result.current.attach("library");
        });
        await waitFor(() => expect(result.current.phase.kind).toBe("failed"));
        expect(result.current.sight?.photo.uri).toBe("file:///cache/receipt.jpg");

        await act(async () => {
            result.current.retry();
        });
        await waitFor(() => expect(result.current.phase).toMatchObject({ kind: "failed", reason: "provider" }));
        await act(async () => {
            result.current.retry();
        });
        turns = [ANSWERED];
        rerender();
        await waitFor(() => expect(result.current.phase.kind).toBe("missed"));
        const [first, second, third] = vi.mocked(transport.look).mock.calls.map(([request]) => request.captureId);
        expect([second, third]).toStrictEqual([first, first]);
        expect(result.current.sight?.captureId).toBe(first);

        await act(async () => {
            result.current.sendText("quince");
        });
        expect(result.current.sight).toBeNull();
    });

    it("reads a photo recovered from the camera without opening the mic, which would count another capture", async () => {
        recovered.photos = [{ height: 4000, uri: "file:///cache/recovered.jpg", width: 3000 }];
        const transport = makeTransport();
        const { result } = mount(transport);
        await waitFor(() => expect(result.current.phase.kind).toBe("thinking"));
        expect(result.current.sight?.photo.uri).toBe("file:///cache/recovered.jpg");
        expect(transport.openStream).not.toHaveBeenCalled();
    });
});
