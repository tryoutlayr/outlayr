import { AnswerAdapter } from "@outlayr/ai/answer";
import { chat, toServerSentEventsResponse } from "@tanstack/ai";
import type { StreamChunk, StreamDurability } from "@tanstack/ai";
import { expect, test, vi } from "vite-plus/test";

import { replyLog } from "./lib/oriCapture";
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
    const end = vi.fn(() => Promise.resolve(null));
    const answer = async function* answer() {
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
        durability: { adapter: replyLog(durable, end) },
    });
    const sent = await response.text();
    return { ended: end.mock.calls.length, gone: sent.includes(CHAT_GONE) };
}

test("a reply to a deleted chat ends its run and says the chat is gone", async () => {
    // Each write is refused on its own, and the library sends no code for two different errors.
    const refusing = log(() => Promise.reject(new StreamUnavailable({ reason: "refused" })));
    await expect(reply(refusing)).resolves.toStrictEqual({ ended: 1, gone: true });
});
