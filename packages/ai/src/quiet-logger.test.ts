import { createAnthropicChat } from "@tanstack/ai-anthropic";
import { createOpenaiChat } from "@tanstack/ai-openai";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { expect, test, vi } from "vite-plus/test";

import { generateObject } from "./generate";
import { fakeModel } from "./testing";

const MODEL = "claude-haiku-4-5";

const failWith = async (response: Response) => {
    // The library's own logger picks a different console method per runtime.
    const spies = (["debug", "dir", "error", "info", "log", "warn"] as const).map((method) =>
        vi.spyOn(console, method).mockReturnValue()
    );
    const adapter = createAnthropicChat(MODEL, "key", {
        fetch: () => Promise.resolve(response),
        maxRetries: 0,
    });
    // The path of models without native structured output, whose error quotes the answer.
    Object.assign(adapter, { supportsCombinedToolsAndSchema: () => false });
    const prompt = {
        messages: [{ content: "Pagaste Bs. 1.234,56 a Ana Prueba", role: "user" as const }],
        system: "Extract",
        timeout: "5 seconds" as const,
    };
    await Effect.runPromise(
        Effect.flip(generateObject({ ...fakeModel([]).model, adapter }, Schema.Struct({ shop: Schema.String }), prompt))
    );
    const lines = JSON.stringify(
        spies.map(({ mock }) => mock.calls),
        (_key, value: unknown) => (value instanceof Error ? { ...value, message: value.message } : value)
    );
    vi.restoreAllMocks();
    return lines;
};

test("a failed call logs its status but never the answer it could not use", async () => {
    const prose = await failWith(
        Response.json({
            content: [{ text: "You paid Ana Prueba 1234.56", type: "text" }],
            id: "msg",
            model: MODEL,
            role: "assistant",
            stop_reason: "end_turn",
            type: "message",
            usage: { input_tokens: 1, output_tokens: 1 },
        })
    );
    expect(prose).toContain("anthropic");
    expect(prose).not.toContain("Ana Prueba");

    const refused = await failWith(Response.json({ error: { message: "slow down" }, type: "error" }, { status: 429 }));
    expect(refused).toContain("429");
});

test("a failed OpenAI call logs its code, the only trace its adapter leaves", async () => {
    const log = vi.spyOn(console, "error").mockReturnValue();
    const adapter = createOpenaiChat("gpt-5-mini", "key", {
        fetch: () => Promise.resolve(Response.json({ error: { code: "rate_limit_exceeded" } }, { status: 429 })),
        maxRetries: 0,
    });
    const prompt = { messages: [{ content: "Hi", role: "user" as const }], system: "", timeout: "5 seconds" as const };
    await Effect.runPromise(
        Effect.flip(generateObject({ ...fakeModel([]).model, adapter }, Schema.Struct({ shop: Schema.String }), prompt))
    );
    const lines = JSON.stringify(log.mock.calls);
    vi.restoreAllMocks();

    expect(lines).toContain("rate_limit_exceeded");
});
