import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { readOpenAiEvent } from "./realtime-openai";
import { readScribeMessage, scribeUrl, voiceKeyterms } from "./realtime-scribe";
import type { VoiceKeyterms } from "./realtime-scribe";
import { hear, heardText, NOTHING_HEARD, openTranscriptStream } from "./transcript-stream";
import type { Heard, TranscriptEvent } from "./transcript-stream";

const keytermsSent = (keyterms: VoiceKeyterms) =>
    new URL(scribeUrl({ keyterms, language: "es", model: "m", token: "t" })).searchParams.getAll("keyterms");

const play = (events: (TranscriptEvent | null)[]) =>
    events.reduce<Heard>(
        (heard, event) => (event === null || event.kind === "failed" ? heard : hear(heard, event)),
        NOTHING_HEARD
    );

describe("readScribeMessage", () => {
    it("reads partials as the whole segment so far and commits as final", () => {
        const heard = play([
            readScribeMessage(JSON.stringify({ message_type: "session_started", session_id: "s" })),
            readScribeMessage(JSON.stringify({ message_type: "partial_transcript", text: "twelve" })),
            readScribeMessage(JSON.stringify({ message_type: "partial_transcript", text: "twelve fifty" })),
        ]);
        expect(heardText(heard)).toBe("twelve fifty");
        const done = play([
            readScribeMessage(JSON.stringify({ message_type: "partial_transcript", text: "twelve fifty" })),
            readScribeMessage(JSON.stringify({ message_type: "committed_transcript", text: " twelve fifty at Lidl " })),
        ]);
        expect(done).toStrictEqual({ committed: ["twelve fifty at Lidl"], inProgress: "" });
    });

    it("ignores frames it does not know", () => {
        expect(readScribeMessage("not json")).toBeNull();
        expect(readScribeMessage(JSON.stringify({ message_type: "something_new" }))).toBeNull();
    });

    it("keeps the keyterms within Scribe's 50 terms and 1,000 characters, accounts first", () => {
        const accounts = ["Bancamiga", ...Array.from({ length: 4 }, (_, at) => `Account ${at}`)];
        const children = Array.from({ length: 400 }, (_, at) => `C${at}`);
        const sent = keytermsSent(voiceKeyterms({ accounts, categoryTree: [{ children, name: "Home" }] }));
        expect(sent).toHaveLength(50);
        expect(sent.reduce((chars, term) => chars + term.length, 0)).toBeLessThanOrEqual(1000);
        expect(sent).toContain("bolívares");
        expect(sent).toContain("Bancamiga");

        const long = Array.from({ length: 40 }, (_, at) => `${"Mantenimiento ".repeat(2)}${at}`);
        const capped = keytermsSent(voiceKeyterms({ accounts, categoryTree: [{ children: long, name: "Casa" }] }));
        expect(capped.length).toBeLessThan(50);
        expect(capped.reduce((chars, term) => chars + term.length, 0)).toBeLessThanOrEqual(1000);
    });
});

describe("readOpenAiEvent", () => {
    it("adds deltas up into the segment in progress, then takes the completed transcript", () => {
        const delta = (text: string) =>
            readOpenAiEvent(
                JSON.stringify({ delta: text, item_id: "i", type: "conversation.item.input_audio_transcription.delta" })
            );
        const heard = play([
            readOpenAiEvent(JSON.stringify({ session: {}, type: "session.created" })),
            delta("Twelve"),
            delta(" fifty"),
        ]);
        expect(heardText(heard)).toBe("Twelve fifty");
        const completed = readOpenAiEvent(
            JSON.stringify({
                item_id: "i",
                transcript: "Twelve fifty at Lidl.",
                type: "conversation.item.input_audio_transcription.completed",
            })
        );
        expect(completed).toStrictEqual({ kind: "committed", text: "Twelve fifty at Lidl." });
    });
});

function recording() {
    const socket = Object.assign(new EventTarget(), { close: () => undefined, send: () => undefined });
    const partials: { text: string; probability?: number }[] = [];
    const stream = openTranscriptStream(
        {
            chunk: () => "audio",
            commit: () => "commit",
            connect: () => socket,
            read: readScribeMessage,
            sampleRate: 16_000,
        },
        { onError: () => undefined, onPartial: (text, probability) => partials.push({ text, probability }) }
    );
    const receive = (message: { message_type: string; text?: string; turn_probability?: number }) =>
        socket.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(message) }));
    return { partials, receive, socket, stream };
}

describe("transcript fallback", () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it("keeps partial words tentative even at a high turn probability and waits for the commit", async () => {
        const { partials, receive, socket, stream } = recording();
        socket.dispatchEvent(new Event("open"));
        receive({ message_type: "partial_transcript", text: "twelve", turn_probability: 0.88 });
        expect(partials).toStrictEqual([{ probability: 0.88, text: "twelve" }]);
        const finished = stream.finish();
        receive({ message_type: "committed_transcript", text: "twelve yesterday" });
        socket.dispatchEvent(new Event("close"));
        await expect(finished).resolves.toBe("twelve yesterday");
    });

    it("uses the clip after the socket fails before opening and ignores late text", async () => {
        vi.useFakeTimers();
        const { partials, receive, stream } = recording();
        vi.advanceTimersByTime(5000);
        receive({ message_type: "partial_transcript", text: "late", turn_probability: 1 });
        expect(partials).toStrictEqual([]);
        await expect(stream.finish()).resolves.toBeNull();
    });

    it("uses the clip on disconnect while listening or provider failure during commit", async () => {
        const first = recording();
        first.socket.dispatchEvent(new Event("open"));
        first.socket.dispatchEvent(new Event("close"));
        await expect(first.stream.finish()).resolves.toBeNull();
        const second = recording();
        second.socket.dispatchEvent(new Event("open"));
        const finished = second.stream.finish();
        second.receive({ message_type: "transcriber_error" });
        await expect(finished).resolves.toBeNull();
    });

    it("uses the clip if a commit stalls, even with a usable partial", async () => {
        vi.useFakeTimers();
        const { socket, receive, stream } = recording();
        socket.dispatchEvent(new Event("open"));
        receive({ message_type: "partial_transcript", text: "twelve" });
        const finished = stream.finish();
        vi.advanceTimersByTime(3000);
        await expect(finished).resolves.toBeNull();
    });

    it("does not upload a silent recording", async () => {
        const { socket, receive, stream } = recording();
        socket.dispatchEvent(new Event("open"));
        const finished = stream.finish();
        receive({ message_type: "insufficient_audio_activity" });
        await expect(finished).rejects.toMatchObject({ reason: "silent" });
    });
});
