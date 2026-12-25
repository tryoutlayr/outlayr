import { CANONICAL_CATEGORY_NAMES } from "@outlayr/money/contract";
import { DAY_MS } from "@outlayr/money/ledger-zone";
import { isMatchableKey, merchantKey } from "@outlayr/money/merchant-key";

import { isMerchantDomain, MAX_TAG_LENGTH, MAX_TAGS, PICTOGRAPHIC } from "./sanitizeLimits";

const KNOWLEDGE_KEY_CURRENCY = /^[a-z]{3,4}$/;
const MAX_KNOWLEDGE_KEY_LENGTH = 64;

export function isKnowledgeKey(key: string): boolean {
    const [body = "", ...currencies] = key.split("|");
    return (
        [...body].length <= MAX_KNOWLEDGE_KEY_LENGTH &&
        merchantKey(body) === body &&
        isMatchableKey(body) &&
        currencies.length <= 1 &&
        currencies.every((currency) => KNOWLEDGE_KEY_CURRENCY.test(currency))
    );
}

export const MODEL_TTL_MS = 30 * DAY_MS;
export const WEB_TTL_MS = 90 * DAY_MS;

export const CANONICAL_CATEGORIES: ReadonlySet<string> = new Set([
    ...CANONICAL_CATEGORY_NAMES.expense,
    ...CANONICAL_CATEGORY_NAMES.income,
]);

export interface KnowledgeCandidate {
    categoryName: string | null;
    domain: string | null;
    emoji: string | null;
    key: string;
    parentCategoryName: string | null;
    tags: readonly string[];
}

// A shared country suffix alone would corroborate every merchant in that market.
const SHARED_SUFFIX = /^(?:ac|co|com|edu|go|gob|gov|net|org)\.[a-z]{2}$/i;

export function corroborates(domain: string, sourceUrl: string): boolean {
    if (SHARED_SUFFIX.test(domain) || !URL.canParse(sourceUrl)) {
        return false;
    }
    const { protocol, username, password, hostname } = new URL(sourceUrl);
    if ((protocol !== "https:" && protocol !== "http:") || username || password) {
        return false;
    }
    const normalizedDomain = domain.toLowerCase();
    // Search sometimes returns a fully qualified host with the DNS root dot.
    const host = hostname.replace(/\.$/, "");
    return host === normalizedDomain || host.endsWith(`.${normalizedDomain}`);
}

function tagsAreSanitized(tags: readonly string[]): boolean {
    if (tags.length > MAX_TAGS) {
        return false;
    }
    return tags.every((tag) => tag.length > 0 && tag === tag.trim() && tag.length <= MAX_TAG_LENGTH);
}

function emojiIsSanitized(emoji: string | null): boolean {
    if (emoji === null) {
        return true;
    }
    const trimmed = emoji.trim();
    if (trimmed !== emoji || trimmed.length === 0 || [...trimmed].length > 3) {
        return false;
    }
    return PICTOGRAPHIC.test(trimmed);
}

// The privacy filter: every rule must hold or nothing is written globally. A corroborating source url is what keeps
// a personal string like "Rent for Maria's apartment" out, since no public source exists for it.
export function shouldPublish(candidate: KnowledgeCandidate, sources: readonly { url: string }[]): boolean {
    const { domain } = candidate;
    if (domain === null || !isMerchantDomain(domain)) {
        return false;
    }
    if (!sources.some((source) => corroborates(domain, source.url))) {
        return false;
    }
    if (candidate.categoryName === null || !CANONICAL_CATEGORIES.has(candidate.categoryName)) {
        return false;
    }
    if (!isKnowledgeKey(candidate.key)) {
        return false;
    }
    if (!tagsAreSanitized(candidate.tags)) {
        return false;
    }
    if (!emojiIsSanitized(candidate.emoji)) {
        return false;
    }
    return true;
}
