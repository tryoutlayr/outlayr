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

// Seven words is the longest real name on the list so far.
const MAX_BUSINESS_WORDS = 7;
const PERSONAL_REFERENCE = /@|(?:\d\D?){5}/u;

// What joins a business to the rest of a note: "El Corral con Pedro". Under 1% of the shops on the list have one.
const NOTE_WORDS: ReadonlySet<string> = new Set(["avec", "con", "for", "fur", "mit", "para", "por", "pour", "with"]);

/** A model picks the name out of what a person wrote, and this refuses the picks that kept some of the note. */
export function isBusinessName(name: string): boolean {
    const words = merchantKey(name).split(" ");
    return (
        !PERSONAL_REFERENCE.test(name) &&
        words.length <= MAX_BUSINESS_WORDS &&
        !words.some((word) => NOTE_WORDS.has(word))
    );
}

const plain = (text: string) => text.normalize("NFD").replaceAll(/\p{M}/gu, "").toLowerCase();

/**
 * Whether a company's own website has its name for an address, as chase.com or cash.app do. An answer can repeat words
 * that only came from the person, and those must not reach a list everyone reads.
 */
export function isNameOfSite(company: string, domain: string): boolean {
    const name = plain(company).replaceAll(/[^\p{L}\p{N}]/gu, "");
    const labels = plain(domain).replaceAll("-", "").split(".");
    // Never the ending by itself: it names no company.
    return labels
        .slice(0, -1)
        .some((_, from) =>
            labels.slice(from).some((_label, more) => labels.slice(from, from + more + 1).join("") === name)
        );
}

/** Whether the public web calls a business by this name: its own site, or the title of a page the search found. */
export function isPublicName(name: string, domain: string, sources: readonly { title?: string }[]): boolean {
    const words = merchantKey(name).split(" ");
    return (
        isNameOfSite(name, domain) ||
        sources.some(({ title = "" }) => {
            const said = new Set(merchantKey(title).split(" "));
            return words.every((word) => said.has(word));
        })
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
