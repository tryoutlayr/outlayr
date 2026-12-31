import { DAY, HOUR, RateLimiter } from "@convex-dev/rate-limiter";
import { generateObject } from "@outlayr/ai/generate";
import type { TextModel } from "@outlayr/ai/model";
import { isPickableCurrency } from "@outlayr/money/currency";
import { MERCHANT_CATALOG } from "@outlayr/money/merchant-catalog";
import { descriptorKey, isMatchableKey, knowledgeKey, knowledgeKeys, merchantKey } from "@outlayr/money/merchant-key";
import { buildPatternIndex } from "@outlayr/money/pattern-index";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { components, internal } from "../convex/_generated/api";
import type { ActionCtx, MutationCtx } from "../convex/_generated/server";
import type { Suggestion } from "./enrichment.spec";
import { CATEGORY_RULES, placeCategory } from "./lib/categoryChoice";
import { encodePromptData, LANGUAGE_PATTERN, promptCategories } from "./lib/ledgerPrompt";
import type { CategoryBranch } from "./lib/ledgerPrompt";
import { fixedBurst } from "./lib/limits";
import { isMerchantDomain, MAX_DOMAIN_LENGTH, MAX_TAG_LENGTH, MAX_TAGS, PICTOGRAPHIC } from "./lib/sanitizeLimits";
import { tagLanguage } from "./merchantKnowledge";

export const MAX_NAME_LENGTH = 64;
const MAX_KNOWN_CATEGORY_NAMES = 60;
/** The action's own budget under the client's 9s `Promise.race` abort. */
export const REQUEST_TIMEOUT_MS = 8000;

export const BACKGROUND_REQUEST_TIMEOUT_MS = 60_000;

export const GROUNDED_REQUEST_TIMEOUT_MS = 120_000;

export const EMPTY: Suggestion = {
    categoryName: null,
    domain: null,
    emoji: null,
    grounding: false,
    isNewCategory: false,
    merchantName: null,
    parentCategoryName: null,
    tags: [],
};

const DOMAIN_CONFIDENCE = ["high", "medium", "low"] as const;

function domainAccepted(confidence: (typeof DOMAIN_CONFIDENCE)[number] | null | undefined): boolean {
    return confidence === "high";
}

/** Untrusted model output; this is only the JSON shape. */
const ModelOutput = Schema.Struct({
    /** Brand before domain measurably fixes the domain's spelling. */
    brand: Schema.optionalKey(Schema.NullOr(Schema.String)),
    purchase: Schema.optionalKey(Schema.NullOr(Schema.String)),
    categoryName: Schema.NullOr(Schema.String),
    domain: Schema.NullOr(Schema.String),
    /** Only `high` keeps the domain, so the prompt can demand a best guess. */
    domainConfidence: Schema.optionalKey(Schema.NullOr(Schema.Literals(DOMAIN_CONFIDENCE))),
    emoji: Schema.optionalKey(Schema.NullOr(Schema.String)),
    isNewCategory: Schema.Boolean,
    // Nullish: a missing optional field must not cost the category and tags.
    parentCategoryName: Schema.optionalKey(Schema.NullOr(Schema.String)),
    tags: Schema.Array(Schema.String),
});

/** Keyed by `identity.tokenIdentifier`, never a client argument; checked before the sharded global limit. */
export const rateLimiter = new RateLimiter(components.rateLimiter, {
    enrichmentBackground: fixedBurst("enrichmentBackground", false),
    // `shards: 10` is load-bearing: one unsharded counter throws OCC conflicts.
    enrichmentGlobal: {
        kind: "fixed window",
        period: HOUR,
        rate: 2000,
        shards: 10,
    },
    enrichmentPerUser: fixedBurst("enrichment", false),
    enrichmentQueue: fixedBurst("enrichmentQueue", false),
    // Consumed in `groundedLookup.run` and `enrichmentQueue.resolveJob`; `maybeScheduleGrounded` only reads it.
    groundedPerKey: {
        capacity: 1,
        kind: "token bucket",
        period: DAY,
        rate: 1,
    },
    merchantWebsitePerUser: {
        capacity: 10,
        kind: "token bucket",
        period: DAY,
        rate: 10,
    },
    // Anti-abuse, not cost control: `groundedBudgetMicros` is the backstop.
    groundedPerUser: {
        capacity: 20,
        kind: "token bucket",
        period: DAY,
        rate: 100,
    },
});

export function sanitizeTags(tags: readonly string[]): string[] {
    return tags
        .map((tag) => tag.trim())
        .filter((tag) => tag.length > 0)
        .slice(0, MAX_TAGS)
        .map((tag) => tag.slice(0, MAX_TAG_LENGTH));
}

/** Only a bare `host.tld` reaches the logo fetcher. */
export function sanitizeDomain(domain: string | null): string | null {
    if (domain === null) {
        return null;
    }
    const trimmed = domain.trim().toLowerCase().replace(/\.$/, "");
    if (trimmed.length === 0 || trimmed.length > MAX_DOMAIN_LENGTH) {
        return null;
    }
    // Grounded lookups return `www.` domains; the logo Worker files every logo under the apex.
    const apex = trimmed.startsWith("www.") ? trimmed.slice(4) : trimmed;
    return isMerchantDomain(apex) ? apex : null;
}

export function sanitizeMerchantName(name: string | null): string | null {
    const trimmed = name?.trim() ?? "";
    return trimmed.length === 0 || [...trimmed].length > MAX_NAME_LENGTH ? null : trimmed;
}

const REGION_CODE_PATTERN = /^[A-Z]{2}$/;

/** Client-submitted: validated before it reaches a prompt. */
export function sanitizeRegionCode(region: string | undefined): string | undefined {
    if (region === undefined) {
        return;
    }
    const trimmed = region.trim().toUpperCase();
    return REGION_CODE_PATTERN.test(trimmed) ? trimmed : undefined;
}

export function sanitizeLocale(locale: string | undefined): string | undefined {
    const trimmed = locale?.trim();
    return trimmed !== undefined && LANGUAGE_PATTERN.test(trimmed) ? trimmed : undefined;
}

/** Client-submitted and it partitions the knowledge cache and per-key gate, so only pickable codes pass. */
export function sanitizeCurrencyCode(currency: string | undefined): string | undefined {
    if (currency === undefined) {
        return;
    }
    const trimmed = currency.trim().toUpperCase();
    return isPickableCurrency(trimmed) ? trimmed : undefined;
}

const DESCRIPTOR_LINE =
    'The name is usually a card-terminal or bank-statement descriptor rather than a clean brand name, so decode it first: a word before "*" is often a payment processor or terminal provider (SQ, TST, SP, PAYPAL, NYX, SUMUP, IZ, ZTL, PP, GOOGLE, APPLE.COM) rather than the merchant, unless that company is itself the seller; letters and digits after "*" are often a booking or reference code; a trailing legal-entity suffix (AE, ABEE, ABEET, EPE, IKE, SA, SAS, SL, SRL, SPA, GMBH, AG, LTD, LLC, INC, BV) is not part of the name; and the name may be truncated, abbreviated, run together without spaces, uppercase, or carry a city, airport, store number or country.';

/** Measured: a best guess kept only at `high` confidence beats "only if confident". */
const DOMAIN_LINE =
    "Give the primary website of the identified seller or place. Keep its exact spelling, digits, hyphens and country suffix (coca-cola.com, hm.com, bahn.de). Prefer the official local site when the market is clear. For a public venue with no site use its official operator. Return a bare apex domain, never a logo host, processor or directory. Rate the website separately from the name: high if you recognize the actual address, medium for a plausible match, low for a guess. Never build a domain by adding .com to a name. Use null for no identifiable site.";

const MERCHANT_INDEX = buildPatternIndex(MERCHANT_CATALOG);
const TOP_UP = /^(?:recarga|top up) | (?:recarga|top up)$/g;

export function catalogMatch(name: string) {
    return MERCHANT_INDEX.get(merchantKey(name)) ?? MERCHANT_INDEX.get(descriptorKey(name).replaceAll(TOP_UP, ""));
}

// Statements shorten brands by dropping letters (AMZN) or cutting off the end.
function abbreviates(word: string, brand: string): boolean {
    if (!isMatchableKey(word) || word[0] !== brand[0]) {
        return false;
    }
    let index = 0;
    for (const letter of brand) {
        if (letter === word[index]) {
            index += 1;
        }
    }
    return index === word.length;
}

export function groundedMerchantName(descriptor: string, proposed: string | null): string | null {
    const name = sanitizeMerchantName(proposed);
    if (name === null) {
        return null;
    }
    const brand = merchantKey(name);
    const entry = MERCHANT_INDEX.get(brand);
    const input = merchantKey(descriptor);
    // Search may silently correct a local business to a better-known chain. Only compare like scripts.
    if (!entry || !/^[a-z]+$/.test(brand) || !/^[a-z0-9 ]+$/.test(input)) {
        return name;
    }
    const compact = input.replaceAll(" ", "");
    if (entry.patterns.some((pattern) => compact.includes(pattern.replaceAll(" ", "")))) {
        return name;
    }
    return input.split(" ").some((word) => abbreviates(word, brand)) ? name : null;
}

function catalogDomain(match: ReturnType<typeof catalogMatch>, brand: string | null, currency?: string) {
    if (!match || !brand) {
        return null;
    }
    const key = merchantKey(brand);
    if (key !== merchantKey(match.label) && MERCHANT_INDEX.get(key) !== match) {
        return null;
    }
    return catalogWebsite(match, currency);
}

function catalogWebsite(match: (typeof MERCHANT_CATALOG)[number], currency?: string) {
    const local = "localDomains" in match ? match.localDomains.find((site) => site.currency === currency) : undefined;
    return sanitizeDomain(local?.domain ?? match.domain);
}

// Keep single-word prefixes local. The index puts longer aliases first.
function catalogPrefix(name: string, currency?: string) {
    const key = descriptorKey(name);
    for (const [pattern, entry] of MERCHANT_INDEX) {
        if ("exact" in entry || !key.startsWith(`${pattern} `)) {
            continue;
        }
        if (
            pattern.includes(" ") ||
            ("localDomains" in entry && entry.localDomains.some((site) => site.currency === currency))
        ) {
            return entry;
        }
    }
}

export function catalogSearchHint(name: string, currency?: string) {
    const entry = catalogMatch(name) ?? catalogPrefix(name, currency);
    if (!entry) {
        return;
    }
    const domain = catalogWebsite(entry, currency);
    return domain ? { domain, name: entry.label } : undefined;
}

export interface MerchantInput {
    categoryTree?: readonly CategoryBranch[];
    currency?: string;
    income: boolean;
    locale?: string;
    name: string;
    regionCode?: string;
}

export interface RunSuggestArgs extends MerchantInput {
    categoryTree: readonly CategoryBranch[];
    timeoutMs?: number;
}

export function merchantData({ categoryTree, currency, income, locale, name, regionCode }: MerchantInput) {
    return {
        categoryTree: categoryTree && promptCategories(categoryTree.slice(0, MAX_KNOWN_CATEGORY_NAMES)),
        currency,
        income,
        locale,
        name,
        regionCode,
    };
}

export const EMOJI_AND_TAGS_LINE =
    "Set emoji to a single emoji that suits the category, or null. Suggest at most 3 short tags, written in the language of locale even when the merchant name is in another language.";

export const MERCHANT_RULES = [
    DESCRIPTOR_LINE,
    "Use the descriptor's location first, then the charge currency. The device regionCode breaks ties because the person may be travelling. Fall back to a globally known match if no local one fits.",
    "Distinguish the seller from the processor, venue and other businesses with the same name. A familiar word or processor alone cannot establish the seller's identity. If several sellers still fit, set domainConfidence to low even when the purchase is clear.",
    "Use only public merchant information for the display name and tags. Leave out personal names from transfers, account details, reference codes and private category labels.",
];

const FAST_CATEGORY_RULES = [
    "An explicit item or purpose takes priority. Otherwise infer the usual purchase from the merchant's line of business in this market. You do not need the exact item, brand spelling or website to categorize it.",
    "A supermarket or convenience store suggests groceries, a telecom provider suggests phone or internet, and a marketplace or department store with no item specified fits a general shopping category. Use the ledger's own names.",
    "Leave the category blank only when neither the description nor the business tells you what the payment was for, as with a bare reference or a personal transfer without a memo.",
];

/** A model asked for one emoji sometimes answers a sentence. */
export function sanitizeEmoji(emoji: string | null): string | null {
    if (emoji === null) {
        return null;
    }
    const trimmed = emoji.trim();
    if (trimmed.length === 0 || [...trimmed].length > 3) {
        return null;
    }
    return PICTOGRAPHIC.test(trimmed) ? trimmed : null;
}

export interface TreeCandidate {
    categoryName: string | null;
    merchantName?: string | null;
    domain: string | null;
    emoji: string | null;
    parentCategoryName: string | null;
    tags: readonly string[];
}

/** The same merchant can be new for one user and known for another. */
export function applyToTree(tree: readonly CategoryBranch[], candidate: TreeCandidate): Omit<Suggestion, "grounding"> {
    return {
        ...placeCategory(tree.slice(0, MAX_KNOWN_CATEGORY_NAMES), candidate),
        domain: candidate.domain,
        emoji: candidate.emoji,
        merchantName: candidate.merchantName ?? null,
        tags: [...candidate.tags],
    };
}

/** Exported so tests can inject a fake model. */
export const runSuggest = Effect.fn("Enrichment.runSuggest")(function* runSuggest(
    model: TextModel,
    args: RunSuggestArgs
) {
    const match = catalogMatch(args.name);
    const data = {
        ...merchantData(args),
        catalogMatch: match && { name: match.label, usualCategory: match.categoryName },
    };

    const output = yield* generateObject(model, ModelOutput, {
        messages: [{ content: encodePromptData(data), role: "user" }],
        system: [
            "Decode the merchant descriptor in name. Classify income when income is true and expenses otherwise.",
            ...MERCHANT_RULES,
            "Set brand to the seller's public trading name, even for a short local name or when the website or purchase is unknown. Keep the brand on the statement over a parent company or sibling brand. Remove payment and recharge wording. Use null for people, private notes or an unidentified seller.",
            ...(match
                ? [
                      "catalogMatch is a possible business and its usual category. Ignore it if the seller or market differs. Classify the actual purchase in the ledger's own categories.",
                  ]
                : []),
            "Set purchase to what the money most likely paid for, in a few words.",
            ...CATEGORY_RULES,
            ...(model.route.model === "fast" ? FAST_CATEGORY_RULES : []),
            EMOJI_AND_TAGS_LINE,
            "For a person-to-person payment, use the memo to categorize the expense if possible. The payment app only moved the money. Set brand and domain to null even if you recognize the app, unless the app itself sold the service.",
            DOMAIN_LINE,
        ].join("\n"),
        timeout: args.timeoutMs ?? REQUEST_TIMEOUT_MS,
    });

    const merchantName = sanitizeMerchantName(output.brand ?? null);
    const domain = domainAccepted(output.domainConfidence) ? sanitizeDomain(output.domain) : null;
    const suggestion: Suggestion = {
        ...applyToTree(args.categoryTree, {
            categoryName: output.categoryName,
            domain: domain ?? catalogDomain(match, merchantName, args.currency),
            emoji: sanitizeEmoji(output.emoji ?? null),
            merchantName,
            parentCategoryName: output.parentCategoryName ?? null,
            tags: sanitizeTags(output.tags),
        }),
        grounding: false,
    };
    return suggestion;
});

export const GROUNDED_LOOKUP_META_KEY = "groundedLookup";

export interface GroundedScheduleArgs {
    currency?: string;
    distinctId?: string;
    groundedLookup: boolean;
    income: boolean;
    locale?: string;
    name: string;
    regionCode?: string;
}

/** `Pick` so a `convex-test` ctx fits without a widening cast. */
// The rate limiter takes a mutation or an action ctx and tells them apart by `meta`, so this stays a union.
export type GroundedScheduleCtx =
    | Pick<MutationCtx, "runQuery" | "runMutation" | "scheduler" | "meta">
    | Pick<ActionCtx, "runQuery" | "runMutation" | "runAction" | "scheduler" | "meta">;

/**
 * The model's tags for a shared hit whose own are in another language, saved onto that row so the next reader in this
 * language gets it whole. The hit keeps its trusted category and domain either way; a failed call leaves it untagged.
 */
export const tagsForHit = Effect.fn("Enrichment.tagsForHit")(function* tagsForHit(
    ctx: Pick<ActionCtx, "runMutation">,
    hit: { readonly key: string; readonly merchantName?: string | undefined },
    model: TextModel,
    args: RunSuggestArgs
): Effect.fn.Return<readonly string[]> {
    const language = tagLanguage(args.locale);
    if (hit.merchantName === undefined) {
        return [];
    }
    // The row's merchant, not the descriptor: a hit can come through an alias key. No category tree either, since
    // these tags are shared and the person's own category names stay out of the prompt.
    const answer = yield* runSuggest(model, { ...args, categoryTree: [], name: hit.merchantName }).pipe(
        Effect.catchTags({ ModelCallError: () => Effect.succeed(null) })
    );
    // An empty answer would mark the row filled for this language and drop tags another language can use.
    if (answer === null || language === undefined || answer.tags.length === 0) {
        return [];
    }
    yield* Effect.promise(() =>
        ctx.runMutation(internal.merchantKnowledge.recordTags, {
            key: hit.key,
            tagLanguage: language,
            tags: [...answer.tags],
        })
    );
    return answer.tags;
});

/** A note's web answer is filed under the business alone, so the name the model read in the note finds that site. */
export const withSharedSite = Effect.fn("Enrichment.withSharedSite")(function* withSharedSite<
    A extends Pick<Suggestion, "domain" | "merchantName">,
>(ctx: Pick<ActionCtx, "runQuery">, answer: A, currency: string | undefined): Effect.fn.Return<A> {
    if (answer.domain !== null || answer.merchantName === null) {
        return answer;
    }
    const keys = knowledgeKeys(answer.merchantName, currency);
    const now = yield* Clock.currentTimeMillis;
    const known = yield* Effect.promise(() => ctx.runQuery(internal.merchantKnowledge.lookup, { keys, now }));
    return known?.source === "web" ? { ...answer, domain: known.domain } : answer;
});

export function needsGroundedLookup(result: Pick<Suggestion, "categoryName" | "domain">): boolean {
    return result.categoryName === null || result.domain === null;
}

/**
 * `groundedPerKey` read and `groundedPerUser` spent here; `categoryTree` is not a parameter, so scheduled args cannot
 * carry it.
 */
export const maybeScheduleGrounded = Effect.fn("Enrichment.maybeScheduleGrounded")(function* maybeScheduleGrounded(
    ctx: GroundedScheduleCtx,
    tokenIdentifier: string,
    args: GroundedScheduleArgs
): Effect.fn.Return<boolean> {
    if (!args.groundedLookup) {
        return false;
    }
    const consented = yield* Effect.promise(() => ctx.runQuery(internal.enrichment.groundedConsent, {}));
    if (!consented) {
        return false;
    }
    const key = knowledgeKey(args.name, args.currency);
    const fresh = yield* Effect.promise(() => rateLimiter.check(ctx, "groundedPerKey", { key }));
    if (!fresh.ok) {
        const spent = yield* Effect.promise(() => rateLimiter.getValue(ctx, "groundedPerKey", { key }));
        return (yield* Clock.currentTimeMillis) - spent.ts < GROUNDED_REQUEST_TIMEOUT_MS;
    }
    const gate = yield* Effect.promise(() =>
        rateLimiter.limit(ctx, "groundedPerUser", {
            key: tokenIdentifier,
        })
    );
    if (!gate.ok) {
        return false;
    }
    yield* Effect.promise(() =>
        ctx.scheduler.runAfter(0, internal.groundedLookup.run, {
            currency: args.currency,
            distinctId: args.distinctId,
            income: args.income,
            key,
            locale: args.locale,
            name: args.name,
            regionCode: args.regionCode,
        })
    );
    return true;
});
