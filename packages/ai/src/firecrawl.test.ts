import { FakeTextAdapter } from "@tanstack/ai/testing";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { afterEach, expect, test, vi } from "vite-plus/test";

import { firecrawlSearch } from "./firecrawl";
import { generateGrounded } from "./generate";
import { answers, fakeModel } from "./testing";

afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

const searchCall = (queries: readonly string[]) => ({
    finishReason: "tool_calls" as const,
    toolCalls: [{ input: { queries }, name: "web_search" }],
});

test("charges only the queries Firecrawl answered under the cap, and keeps their result URLs as sources", async () => {
    vi.stubEnv("FIRECRAWL_API_KEY", "fc-test");
    vi.stubGlobal(
        "fetch",
        vi.fn(async (_url: string, init: RequestInit) => {
            const { query } = JSON.parse(String(init.body));
            if (query === "down") {
                return Response.json({ error: "Rate limit exceeded" }, { status: 429 });
            }
            return Response.json({ data: { web: [{ url: `https://${query}.example/` }] } });
        })
    );
    const webSearch = Option.getOrThrow(
        await Effect.runPromise(
            Effect.gen(function* webSearch() {
                return yield* firecrawlSearch;
            })
        )
    );
    // The plain fake adapter, since fakeModel's adapter treats every web_search call as provider-hosted.
    const adapter = new FakeTextAdapter("fake-model", {});
    adapter.setResponses([
        searchCall(["farmatodo", "texaco"]),
        searchCall(["ampm", "down"]),
        searchCall(["over-cap"]),
        answers({ ok: true }),
    ]);
    const model = { ...fakeModel([]).model, adapter };

    const grounded = await Effect.runPromise(
        generateGrounded(
            { ...model, webSearch },
            { maxSearches: 4, maxTurns: 5, messages: [], system: "", timeout: "5 seconds" }
        )
    );

    expect(Option.getOrThrow(grounded)).toMatchObject({
        searches: 3,
        sources: [
            { url: "https://farmatodo.example/" },
            { url: "https://texaco.example/" },
            { url: "https://ampm.example/" },
        ],
    });
});
