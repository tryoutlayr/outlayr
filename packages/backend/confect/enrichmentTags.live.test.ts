/// <reference types="vite/client" />

import { liveModel } from "@outlayr/ai/testing";
import { route } from "@outlayr/model-router/route";
import * as Effect from "effect/Effect";
import { describe, expect, it } from "vite-plus/test";

import { BACKGROUND_REQUEST_TIMEOUT_MS, runSuggest } from "./enrichment";

// The capture route, which answered «Con groceries, market.» for a Spanish user (#1274).
const model = await liveModel(route({ feature: "category_suggest" }));

const ENGLISH =
    /\b(?:groceries|grocery|market|supermarket|food|shopping|store|pharmacy|drugstore|health|medicine|medication)\b/i;

describe.skipIf(model === undefined)("runSuggest tags against the live model", () => {
    it.each(["MERCADO LOS CEDROS", "Farmatodo"])("writes tags for %s in the person's language", async (name) => {
        if (model === undefined) {
            throw new Error("no live model");
        }
        const suggestion = await Effect.runPromise(
            runSuggest(model, {
                categoryTree: [{ children: [], name: "Supermercado" }],
                currency: "VES",
                income: false,
                locale: "es-VE",
                name,
                regionCode: "VE",
                timeoutMs: BACKGROUND_REQUEST_TIMEOUT_MS,
            })
        );
        console.info(name, suggestion.tags);
        expect(suggestion.tags.length).toBeGreaterThan(0);
        expect(suggestion.tags.filter((tag) => ENGLISH.test(tag))).toStrictEqual([]);
    });
});
