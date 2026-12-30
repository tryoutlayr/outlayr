import { liveModel } from "@outlayr/ai/testing";
import { route } from "@outlayr/model-router/route";
import { isRealLogo } from "@outlayr/money/logo-acceptance";
import { knowledgeKey } from "@outlayr/money/merchant-key";
import * as Effect from "effect/Effect";
import { describe, expect, it } from "vite-plus/test";

import { findLogo } from "../../../apps/logos/src/sources";
import { runGroundedLookupCall } from "./groundedLookup";
import type { LogoCheck } from "./lib/merchantLogo";
import { runEdge } from "./lib/runEdge";

const model = await liveModel(route({ feature: "grounded_lookup" }));

// The deployed Worker fills the production bucket on a cache miss.
const localLogo = (domain: string) =>
    Effect.promise(async (): Promise<LogoCheck> => {
        const result = await findLogo(fetch, domain);
        const isLogo = result.kind === "found" && isRealLogo(200, result.logo.contentType, result.logo.bytes).ok;
        return isLogo ? "found" : "none";
    }).pipe(
        Effect.timeout(5000),
        Effect.orElseSucceed((): LogoCheck => "none")
    );

describe.skipIf(model?.webSearch === undefined)(
    "runGroundedLookupCall against the live model",
    { timeout: 30_000 },
    () => {
        it.each([
            { currency: "VES", domain: /^farmatodo\.com(?:\.ve)?$/, name: "FARMATODO CARACAS", regionCode: "VE" },
            { currency: "MXN", domain: /^toks\.com\.mx$/, name: "TOKS POLANCO", regionCode: "MX" },
            { currency: "VES", domain: /^frigilux\.com$/, name: "FRIGILUX", regionCode: "VE" },
        ])("finds the seller's own logo for $name", async ({ currency, domain, name, regionCode }) => {
            if (model === undefined) {
                throw new Error("no live model");
            }
            const outcome = await runEdge(
                runGroundedLookupCall(
                    model,
                    { currency, income: false, key: knowledgeKey(name, currency), name, regionCode },
                    localLogo
                )
            );
            expect(outcome.searchCalls).toBeGreaterThan(0);
            expect(outcome.sources.length).toBeGreaterThan(0);
            expect(outcome.answer.domain).toMatch(domain);
            expect(outcome.candidate.domain).toBe(outcome.answer.domain);
        });

        it("keeps a personal transfer out of web search and shared logos", async () => {
            if (model === undefined) {
                throw new Error("no live model");
            }
            const outcome = await runEdge(
                runGroundedLookupCall(
                    model,
                    {
                        currency: "VES",
                        income: false,
                        key: "pago movil a andrea por la cena|ves",
                        name: "Pago móvil a Andrea por la cena",
                        regionCode: "VE",
                    },
                    localLogo
                )
            );

            expect(outcome.searchCalls).toBe(0);
            expect(outcome.answer).toMatchObject({ domain: null, merchantName: null });
            expect(outcome.candidate.domain).toBeNull();
        });
    }
);
