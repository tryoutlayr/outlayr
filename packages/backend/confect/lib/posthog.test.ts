import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { fetchPostHogStats } from "../openStats";
import { captureGeneration } from "./aiTracing";
import { postHogConfig } from "./config";
import { outboundHttp } from "./http";
import { erasePostHogPerson } from "./posthog";
import { runEdge } from "./runEdge";

afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
});

function migration() {
    vi.stubEnv("POSTHOG_REGION", "eu");
    vi.stubEnv("POSTHOG_PROJECT_TOKEN", "phc_test");
    vi.stubEnv("POSTHOG_LEGACY_REGION", "us");
    vi.stubEnv("POSTHOG_LEGACY_PROJECT_ID", "12345");
    vi.stubEnv("POSTHOG_LEGACY_PERSONAL_API_KEY", "old-key");
}

const erase = () => runEdge(erasePostHogPerson("account-1").pipe(Effect.provide(outboundHttp)));

describe("regional PostHog routing", () => {
    it("keeps both ingestion and public queries in the new region during migration", async () => {
        migration();
        const destinations = new Set<string>();
        vi.stubGlobal("fetch", async (input: URL) => {
            destinations.add(String(input));
            return Response.json({ results: [] });
        });

        await runEdge(captureGeneration("trace", {}).pipe(Effect.provide(outboundHttp)));
        const config = Option.getOrThrow(await runEdge(postHogConfig));
        await runEdge(fetchPostHogStats(config).pipe(Effect.provide(outboundHttp)));

        expect(destinations).toStrictEqual(
            new Set(["https://eu.i.posthog.com/i/v0/e/", "https://eu.posthog.com/api/projects/12345/query/"])
        );
    });

    it("never falls back to US ingestion on a misspelled region", async () => {
        vi.stubEnv("POSTHOG_REGION", "europe");
        vi.stubEnv("POSTHOG_PROJECT_TOKEN", "phc_test");
        const send = vi.fn();
        vi.stubGlobal("fetch", send);

        await runEdge(captureGeneration("trace", {}).pipe(Effect.provide(outboundHttp)));
        await expect(erase()).rejects.toMatchObject({ reason: "invalidConfig" });
        expect(send).not.toHaveBeenCalled();
    });

    it("retries a legacy failure even when both regions use the same project number", async () => {
        migration();
        let refuseLegacy = true;
        const requests = new Map<string, { authorization: string | null; body: string }>();
        vi.stubGlobal("fetch", async (input: URL, init: RequestInit) => {
            requests.set(input.hostname, {
                authorization: new Headers(init.headers).get("authorization"),
                body: await new Response(init.body).text(),
            });
            const refused = refuseLegacy && input.hostname === "us.posthog.com";
            return Response.json({ deletion_errors: refused ? [{}] : [] });
        });

        await expect(erase()).rejects.toMatchObject({ reason: "deletionErrors" });
        refuseLegacy = false;
        requests.clear();
        await erase();
        const body = JSON.stringify({ delete_events: true, delete_recordings: true, distinct_ids: ["account-1"] });
        expect(requests).toStrictEqual(
            new Map([
                ["eu.posthog.com", { authorization: "Bearer test-posthog-personal-api-key", body }],
                ["us.posthog.com", { authorization: "Bearer old-key", body }],
            ])
        );
    });

    it("erases once with the current key when both settings point to the same project", async () => {
        migration();
        vi.stubEnv("POSTHOG_LEGACY_REGION", "eu");
        const authorizations: (string | null)[] = [];
        vi.stubGlobal("fetch", async (_input: URL, init: RequestInit) => {
            authorizations.push(new Headers(init.headers).get("authorization"));
            return Response.json({ deletion_errors: [] });
        });

        await erase();
        expect(authorizations).toStrictEqual(["Bearer test-posthog-personal-api-key"]);
    });
});
