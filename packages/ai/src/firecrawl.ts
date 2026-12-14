import { toolDefinition } from "@tanstack/ai";
import * as Config from "effect/Config";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";

import { secret } from "./provider";
import type { WebSearch } from "./provider";

const SEARCH_URL = "https://api.firecrawl.dev/v2/search";
const RESULTS_PER_QUERY = 5;
const QUERY_TIMEOUT_MS = 10_000;

const SearchInput = Schema.Struct({ queries: Schema.Array(Schema.String) });

const SearchResponse = Schema.Struct({
    data: Schema.Struct({
        web: Schema.optional(
            Schema.Array(
                Schema.Struct({
                    description: Schema.optional(Schema.String),
                    title: Schema.optional(Schema.String),
                    url: Schema.String,
                })
            )
        ),
    }),
});

type SearchResult = NonNullable<(typeof SearchResponse.Type)["data"]["web"]>[number];

const decodeInput = Schema.decodeUnknownOption(SearchInput);
const decodeResponse = Schema.decodeUnknownOption(SearchResponse);

const searchOnce = async (
    apiKey: Redacted.Redacted,
    query: string,
    regionCode: string | undefined,
    signal: AbortSignal | undefined
): Promise<readonly SearchResult[] | null> => {
    const timeout = AbortSignal.timeout(QUERY_TIMEOUT_MS);
    const response = await fetch(SEARCH_URL, {
        body: JSON.stringify({ country: regionCode, limit: RESULTS_PER_QUERY, query }),
        headers: { Authorization: `Bearer ${Redacted.value(apiKey)}`, "Content-Type": "application/json" },
        method: "POST",
        signal: signal === undefined ? timeout : AbortSignal.any([signal, timeout]),
    }).catch(() => null);
    // Null marks a search Firecrawl refused or never answered, which it does not bill.
    if (response === null || !response.ok) {
        return null;
    }
    return decodeResponse(await response.json().catch(() => null)).pipe(
        Option.flatMap(({ data }) => Option.fromNullishOr(data.web)),
        Option.getOrElse((): readonly SearchResult[] => [])
    );
};

const searchTool =
    (apiKey: Redacted.Redacted): WebSearch =>
    (maxSearches, regionCode) => {
        let used = 0;
        return toolDefinition({
            description:
                "Search the web for a named business or brand. Pass one or two queries; they run at the same time and each returns up to 5 results with url, title and description. Never search generic goods, categories, people or private notes.",
            inputSchema: {
                properties: {
                    queries: { items: { type: "string" }, maxItems: 2, minItems: 1, type: "array" },
                },
                required: ["queries"],
                type: "object",
            },
            name: "web_search",
        }).server(async (input, context) => {
            const queries = decodeInput(input).pipe(
                Option.map(({ queries: asked }) => asked.slice(0, Math.max(0, maxSearches - used))),
                Option.getOrElse((): readonly string[] => [])
            );
            if (queries.length === 0) {
                return { error: "No searches left. Answer from the results you have.", searches: 0, sources: [] };
            }
            used += queries.length;
            const found = await Promise.all(
                queries.map((query) => searchOnce(apiKey, query, regionCode, context?.abortSignal))
            );
            const answered = found.filter((results) => results !== null);
            const sources = [...new Map(answered.flat().map((result) => [result.url, result])).values()];
            return { searches: answered.length, sources };
        });
    };

/** Replaces the provider's hosted search when set, so lookups also run on providers without one. */
export const firecrawlSearch = secret("FIRECRAWL_API_KEY").pipe(Config.map(Option.map(searchTool)));
