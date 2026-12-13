import { merchantKey } from "@outlayr/money/merchant-key";
import { containsTokenSequence } from "@outlayr/money/pattern-index";

import { boundedLevenshtein } from "./edit-distance";
import { MERCHANT_INDEX } from "./merchant-map";
import type { MerchantEntry, MerchantTag } from "./merchant-map";

export interface MerchantMatch {
    readonly categoryName: string;
    readonly domain: string | null;
    readonly tags: readonly MerchantTag[];
}

function resolveAlias(key: string): MerchantEntry | null {
    const tokens = key.split(" ");
    for (const [pattern, entry] of MERCHANT_INDEX) {
        if (entry.exact) {
            continue;
        }
        if (containsTokenSequence(tokens, pattern.split(" "))) {
            return entry;
        }
    }
    return null;
}

const FUZZY_MIN_KEY_LENGTH = 5;
const FUZZY_MAX_DISTANCE = 1;
const FUZZY_EARLY_EXIT_DISTANCE = 2;

function resolveFuzzy(key: string): MerchantEntry | null {
    if (key.length < FUZZY_MIN_KEY_LENGTH) {
        return null;
    }
    const firstChar = key.charAt(0);
    const matches = new Set<MerchantEntry>();
    for (const [pattern, entry] of MERCHANT_INDEX) {
        if (entry.exact) {
            continue;
        }
        if (pattern.charAt(0) !== firstChar) {
            continue;
        }
        if (Math.abs(pattern.length - key.length) > FUZZY_MAX_DISTANCE) {
            continue;
        }
        if (boundedLevenshtein(key, pattern, FUZZY_EARLY_EXIT_DISTANCE) <= FUZZY_MAX_DISTANCE) {
            matches.add(entry);
        }
    }
    if (matches.size !== 1) {
        return null;
    }
    const [only] = matches;
    return only ?? null;
}

function toMatch(entry: MerchantEntry, domain: string | null): MerchantMatch {
    return { categoryName: entry.categoryName, domain, tags: entry.tags };
}

export function resolveMerchant(rawName: string): MerchantMatch | null {
    const key = merchantKey(rawName);
    if (key.length === 0) {
        return null;
    }

    const exact = MERCHANT_INDEX.get(key);
    if (exact != null) {
        return toMatch(exact, exact.domain);
    }

    const alias = resolveAlias(key);
    if (alias != null) {
        return toMatch(alias, alias.domain);
    }

    const fuzzy = resolveFuzzy(key);
    if (fuzzy != null) {
        return toMatch(fuzzy, null);
    }

    return null;
}
