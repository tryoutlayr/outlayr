import { AnswerAdapter } from "@outlayr/ai/answer";
import { chat, toServerSentEventsResponse } from "@tanstack/ai";
import type { StreamChunk, StreamDurability } from "@tanstack/ai";
import { expect, test, vi } from "vite-plus/test";

import { replyLog, settledOnce } from "./lib/oriCapture";
import { CHAT_GONE } from "./lib/oriMessage";
import { StreamUnavailable } from "./oriStreamLog.adapter";

function log(append: (chunks: readonly StreamChunk[]) => Promise<string[]>): StreamDurability {
    return {
        append,
        close: () => Promise.resolve(),
        read: async function* read() {
            // Nothing is replayed here.
        },
        resumeFrom: () => null,
        snapshot: () => Promise.resolve([]),
    };
}

async function reply(durable: StreamDurability) {
    const giveBack = vi.fn(() => Promise.resolve());
    const land = vi.fn((_: string) => Promise.resolve());
    const capture = settledOnce({ giveBack, land });
    const answer = async function* answer() {
        await capture.land("answered");
        yield { answer: { ok: true }, type: "answer" as const };
    };
    const abortController = new AbortController();
    const stream = chat({
        abortController,
        adapter: new AnswerAdapter(answer),
        messages: [{ content: "coffee 4", role: "user" }],
        stream: true,
        threadId: "chat",
    });
    const response = toServerSentEventsResponse(stream, {
        abortController,
        durability: { adapter: replyLog(durable, capture.giveBack) },
    });
    const sent = await response.text();
    return { back: giveBack.mock.calls.length, gone: sent.includes(CHAT_GONE), landed: land.mock.calls.length };
}

test("a reply to a deleted chat gives its capture back and says the chat is gone", async () => {
    // Each write is refused on its own, and the library sends no code for two different errors.
    const refusing = log(() => Promise.reject(new StreamUnavailable({ reason: "refused" })));
    await expect(reply(refusing)).resolves.toStrictEqual({ back: 1, gone: true, landed: 0 });
});

test("a reply that was answered keeps its capture", async () => {
    let offset = 0;
    const stored = log((chunks) =>
        Promise.resolve(
            chunks.map(() => {
                offset += 1;
                return `run:${offset}`;
            })
        )
    );
    await expect(reply(stored)).resolves.toStrictEqual({ back: 0, gone: false, landed: 1 });
});
