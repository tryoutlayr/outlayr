import type { RateLimitConfig } from "@convex-dev/rate-limiter";
import { DAY } from "@convex-dev/rate-limiter";
import { firecrawlSearch } from "@outlayr/ai/firecrawl";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { numberOverride } from "./config";

/** $10 per 1,000 Claude web searches: https://platform.claude.com/docs/en/about-claude/pricing. */
const DEFAULT_SEARCH_PRICE_MICROS = 10_000;
/** 2 credits per query of up to 10 results, at $0.99 per 1,000 credits on Firecrawl Standard: https://www.firecrawl.dev/pricing. */
const FIRECRAWL_SEARCH_PRICE_MICROS = 2000;
/** $0.10 per 1M input tokens on `claude-haiku-5-5`, for prompts up to 100k tokens. */
const DEFAULT_INPUT_PRICE_MICROS_PER_TOKEN = 0.1;
/** $0.50 per 1M output tokens on `claude-haiku-5-5`, for prompts up to 100k tokens. */
const DEFAULT_OUTPUT_PRICE_MICROS_PER_TOKEN = 0.5;
export const DEFAULT_BUDGET_CEILING_MICROS = 200_000_000;
const BUDGET_PERIOD_MS = 30 * DAY;
export const SEARCHES_PER_LOOK = 2;
/** A lookup that names a business without searching for it looks a second time. */
const WORST_CASE_LOOKS = 2;
/** Backs the pessimistic pre-charge. Search results bill as input: one-search lookups measured 14k to 17.5k tokens. */
const ESTIMATED_INPUT_TOKENS = 18_000;
const ESTIMATED_OUTPUT_TOKENS = 420;

const priceOverride = (name: string, fallback: number) =>
    numberOverride(name).pipe(Config.map(Option.getOrElse(() => fallback)));

const searchPriceMicros = Config.all([numberOverride("GROUNDED_SEARCH_PRICE_MICROS"), firecrawlSearch]).pipe(
    Config.map(([override, firecrawl]) =>
        Option.getOrElse(override, () =>
            Option.isSome(firecrawl) ? FIRECRAWL_SEARCH_PRICE_MICROS : DEFAULT_SEARCH_PRICE_MICROS
        )
    )
);

const inputPriceMicrosPerToken = priceOverride(
    "GROUNDED_INPUT_PRICE_MICROS_PER_TOKEN",
    DEFAULT_INPUT_PRICE_MICROS_PER_TOKEN
);

const outputPriceMicrosPerToken = priceOverride(
    "GROUNDED_OUTPUT_PRICE_MICROS_PER_TOKEN",
    DEFAULT_OUTPUT_PRICE_MICROS_PER_TOKEN
);

/** Read live so `npx convex env set GROUNDED_BUDGET_MICROS=0` closes the gate without a deploy. */
export const budgetCeilingMicros = priceOverride("GROUNDED_BUDGET_MICROS", DEFAULT_BUDGET_CEILING_MICROS);

// Passed inline, never registered: a registered config cannot change per call, so the env var could not move it.
export const budgetConfig = Effect.fn("Spend.budgetConfig")(function* budgetConfig() {
    return {
        kind: "fixed window",
        period: BUDGET_PERIOD_MS,
        rate: yield* budgetCeilingMicros,
        shards: 10,
    } satisfies RateLimitConfig;
});

export const estimateMicros = Effect.fn("Spend.estimateMicros")(function* estimateMicros() {
    return (
        WORST_CASE_LOOKS *
        (SEARCHES_PER_LOOK * (yield* searchPriceMicros) +
            ESTIMATED_INPUT_TOKENS * (yield* inputPriceMicrosPerToken) +
            ESTIMATED_OUTPUT_TOKENS * (yield* outputPriceMicrosPerToken))
    );
});

export interface UsageLike {
    inputTokens?: number | null;
    outputTokens?: number | null;
}

export const measureMicros = Effect.fn("Spend.measureMicros")(function* measureMicros(
    usage: UsageLike,
    searchCalls: number
) {
    return (
        searchCalls * (yield* searchPriceMicros) +
        (usage.inputTokens ?? 0) * (yield* inputPriceMicrosPerToken) +
        (usage.outputTokens ?? 0) * (yield* outputPriceMicrosPerToken)
    );
});
