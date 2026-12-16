import { RATE_MARKETS, decodeQuotes, parseRates } from "./rates";
import type { Rate, RateSlug } from "./rates";

const FRESH_FOR_MS = 3 * 60 * 60 * 1000;
const RETRY_AFTER_MS = 60 * 1000;
const FETCH_TIMEOUT_MS = 5000;
const FEED_TTL_SECONDS = 900;

export interface LoadedRates {
    /** False when a feed failed, so a page showing these rates should not be cached. */
    complete: boolean;
    rates: Rate[] | null;
}

const cache = new Map<RateSlug, { expires: number; loaded: Promise<LoadedRates> }>();

async function fetchQuotes(url: string): Promise<unknown[] | null> {
    try {
        const response = await fetch(url, {
            // Each Worker isolate starts with an empty cache, so the data center's cache holds the feed between them.
            cf: { cacheEverything: true, cacheTtlByStatus: { "200-299": FEED_TTL_SECONDS, "300-599": 0 } },
            headers: { accept: "application/json" },
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (!response.ok) {
            return null;
        }
        const body: unknown = await response.json();
        return Array.isArray(body) ? body : null;
    } catch {
        return null;
    }
}

async function fetchRates(slug: RateSlug): Promise<LoadedRates> {
    const feeds = await Promise.all(RATE_MARKETS[slug].urls.map(fetchQuotes));
    const quotes = feeds.map((list) => decodeQuotes(list ?? []));
    const rates = parseRates(slug, quotes.flat(), Date.now());
    // A feed with no usable rows counts as failed, so its missing rates come back on the next retry.
    return {
        complete: rates.length > 0 && quotes.every((list) => list.length > 0),
        rates: rates.length > 0 ? rates : null,
    };
}

export function loadRates(slug: RateSlug): Promise<LoadedRates> {
    const hit = cache.get(slug);
    if (hit && hit.expires > Date.now()) {
        return hit.loaded;
    }
    const entry = { expires: Date.now() + FRESH_FOR_MS, loaded: fetchRates(slug) };
    cache.set(slug, entry);
    // A market with several feeds serves what loaded, but retries soon so a missing row comes back.
    void entry.loaded.then(({ complete }) => {
        if (!complete) {
            entry.expires = Date.now() + RETRY_AFTER_MS;
        }
    });
    return entry.loaded;
}
