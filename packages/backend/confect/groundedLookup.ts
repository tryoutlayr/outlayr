import { generateGrounded } from "@outlayr/ai/generate";
import type { Source } from "@outlayr/ai/generate";
import { resolveTextModel } from "@outlayr/ai/model";
import type { TextModel } from "@outlayr/ai/model";
import { route } from "@outlayr/model-router/route";
import { CANONICAL_CATEGORY_NAMES } from "@outlayr/money/contract";
import { knowledgeKey, knowledgeKeys, merchantKey } from "@outlayr/money/merchant-key";
import * as Clock from "effect/Clock";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { internal } from "../convex/_generated/api";
import type { ActionCtx } from "../convex/_generated/server";
import { isNameOfSite } from "./accountBrand";
import {
    EMOJI_AND_TAGS_LINE,
    GROUNDED_REQUEST_TIMEOUT_MS,
    MERCHANT_RULES,
    catalogSearchHint,
    groundedMerchantName,
    merchantData,
    rateLimiter,
    sanitizeDomain,
    sanitizeEmoji,
    sanitizeTags,
} from "./enrichment";
import type { MerchantInput } from "./enrichment";
import { traceModel } from "./lib/aiTracing";
import { CATEGORY_RULES, sanitizeCategoryName } from "./lib/categoryChoice";
import { encodePromptData } from "./lib/ledgerPrompt";
import type { CategoryBranch } from "./lib/ledgerPrompt";
import { checkLogo } from "./lib/merchantLogo";
import type { LogoCheck } from "./lib/merchantLogo";
import { corroborates, isKnowledgeKey, shouldPublish } from "./lib/merchantTrust";
import type { KnowledgeCandidate } from "./lib/merchantTrust";
import { budgetConfig, estimateMicros, measureMicros, SEARCHES_PER_LOOK } from "./lib/spend";
import { tagLanguage } from "./merchantKnowledge";

const FENCED_JSON = /```(?:json)?\s*([\s\S]*?)```/i;

const GROUNDED_MAX_TURNS = 4;

export interface GroundedRunArgs extends MerchantInput {
    /** Set when name is the company an account is with, not a payee: the scope its shared answers are kept under. */
    accountScope?: string;
    distinctId?: string;
    key: string;
}

const GroundedOutput = Schema.Struct({
    alternateDomain: Schema.optional(Schema.NullOr(Schema.String)),
    canonicalCategory: Schema.optional(Schema.NullOr(Schema.String)),
    categoryName: Schema.NullOr(Schema.String),
    domain: Schema.NullOr(Schema.String),
    domainConfidence: Schema.optional(Schema.NullOr(Schema.Literals(["high", "medium", "low"]))),
    emoji: Schema.optional(Schema.NullOr(Schema.String)),
    merchantName: Schema.optional(Schema.NullOr(Schema.String)),
    parentCategoryName: Schema.optional(Schema.NullOr(Schema.String)),
    privateWords: Schema.optional(Schema.NullOr(Schema.Boolean)),
    tags: Schema.Array(Schema.String),
});

const decodeGroundedOutput = Schema.decodeUnknownOption(GroundedOutput);

const UNPARSEABLE_GROUNDED_OUTPUT: typeof GroundedOutput.Type = {
    categoryName: null,
    domain: null,
    emoji: null,
    tags: [],
};

const JSON_CONTRACT =
    '{"merchantName": string | null, "domain": string | null, "domainConfidence": "high" | "medium" | "low", "alternateDomain": string | null, "categoryName": string | null, "parentCategoryName": string | null, "canonicalCategory": string | null, "emoji": string | null, "tags": string[], "privateWords": boolean}';

function categoryLines(tree: readonly CategoryBranch[] | undefined): string[] {
    if (tree === undefined) {
        return [
            "Choose categoryName from canonicalCategories verbatim or null if none fit confidently. Set parentCategoryName to null.",
        ];
    }
    return [
        ...CATEGORY_RULES,
        "Use the merchant's usual business when no item is given. If the ledger has no dedicated category for a retailer's products, its general shopping category fits an ordinary retail purchase. Keep the category even if the website is unknown.",
        "Independently of the personal category, choose canonicalCategory from canonicalCategories verbatim or null if none fit confidently.",
    ];
}

// The euro, the X codes and dollars, which half of Latin America also pays in, belong to no single country.
const SHARED_CURRENCY = /^(?:EU|US|X)/;

/** The country to search in: the charge's own, since the phone may be travelling, or else the phone's. */
export function searchCountry({ currency, regionCode }: Pick<MerchantInput, "currency" | "regionCode">) {
    // An ISO 4217 code starts with its country's ISO 3166 code.
    return currency === undefined || SHARED_CURRENCY.test(currency) ? regionCode : currency.slice(0, 2);
}

function searchLines(data: MerchantInput, hasHint: boolean) {
    // Broad Venezuelan searches often return only directories, even when the storefront is indexed.
    if (searchCountry(data) === "VE" && !hasHint) {
        return [
            "For a named business, first search site: on the likely customer storefront or booking domain. If uncertain, combine plausible hosts with OR and no other terms. Try the full trading name joined without accents and its short form. Consider .com and local endings, including the short country suffix, e.g. site:ferreterialunanorte.com OR site:lunanorte.com OR site:lunanorte.com.ve in Venezuela.",
            "Check the seller, spelling and market. Reject parked sites, obsolete sites and namesakes. Stop after one search when the active customer site is confirmed. A billing portal, invoice or directory alone does not establish the storefront.",
            "If still unverified, search again for the public brand, country and core service in the local language. Target current products, store locations or bookings. Check for the brand without a leading article or a separate booking name for travel. If the results suggest another official address, target it with site: instead.",
        ];
    }
    return [
        "Search in the local language for the trading name, country and core service. Target the active customer storefront or service, e.g. 'TIENDAS LUNA NORTE' in Venezuela could become 'Tiendas Luna Venezuela tienda en línea'. For manufacturers look for the brand's own products or support. For services look for official bookings or locations.",
        "Stop after one search if a result URL is on the seller's own site. Check spelling first: search may autocorrect an unfamiliar name to a competitor. Otherwise search again using site: with the original distinctive brand, dropping generic words like stores, restaurants and laboratory. Check both .com and the local suffix in one query, e.g. site:brand.com OR site:brand.com.mx. Never include branch details in a domain.",
    ];
}

const SECOND_LOOK_LINE = "name is already confirmed to be a business, so always search.";

function groundedInstructions(data: MerchantInput, hasHint: boolean, secondLook: boolean): string {
    return [
        "Identify the real business, venue or organisation behind name. The transaction is income when income is true, otherwise an expense.",
        ...MERCHANT_RULES,
        ...(secondLook ? [SECOND_LOOK_LINE] : []),
        "Decide first whether name mentions a business. Skip search and return null for merchantName and domain only when it mentions none: a personal payment, a private person's name, a private note, a bare reference, or a plain word for what was bought (carne, helados, aceite del carro). You may still categorize the stated purpose.",
        "Search for every business, even a brand you already know, since only a result URL can confirm its site. Its name can be a designer's or founder's (Carolina Herrera), an everyday word that is a known chain in this market (Olímpica in Colombia), misspelled, or part of a note: for 'cena en El Corral con Pedro' search only El Corral. A first name beside a trade (taxi Miguel, Rosa limpieza) is a private person.",
        "Never put a private person's name, private text, category labels, account numbers or reference codes in a query.",
        ...(hasHint
            ? [
                  "catalogSite is a search lead only. If the seller and market match, search site:<domain> with the brand name first. Verify the site from a result URL and its content. If verified, prefer the catalog storefront over old corporate sites and return its bare domain. Ignore the lead for other sellers and personal payments. If a purchase names only a marketplace, verify the marketplace itself. If it names a specific seller, a marketplace listing cannot prove that seller's website.",
              ]
            : []),
        "Identify the public trading name and country before searching. A district, city, mall or airport after the brand is a branch qualifier. Verify the brand in that country, not the branch. Do not search the raw descriptor.",
        ...searchLines(data, hasHint),
        "Use the result URLs from both searches. A domain in the query or snippet is never proof. Prefer a customer storefront over a corporate site. Product, support, location and legal pages on the brand's site count. Exclude directories, social networks, articles, resellers, charities and parent groups.",
        `Respond with ONLY one JSON object, no markdown fence, no other text, shaped exactly as: ${JSON_CONTRACT}.`,
        "Set merchantName to the clean display name of the business or place, written the way it writes its own name, or null when the text names neither (a person, a private note).",
        "Set privateWords to true when name says more than the business, its branch and bank codes, such as what was bought, why, or with whom ('cena en El Corral con Pedro').",
        "Copy the bare domain from the official result, keeping its full country suffix. For a public attraction without a website, its official operator's page can qualify. Use high confidence for a clear match. Use medium when the distinctive brand and country match but the branch is unconfirmed. Never claim a branch exists based on the brand site. If sellers compete for the same name, the market conflicts or no official URL appears, return domain null and low confidence. Keep the identified brand and classify the purchase independently.",
        "If the results already show another confirmed official site of the same merchant in this market, include its distinct bare domain in alternateDomain. For example, a retailer may have separate storefront and company sites. Otherwise use null. Never search just for an alternate or include a directory, logo service or unrelated seller.",
        ...categoryLines(data.categoryTree),
        EMOJI_AND_TAGS_LINE,
    ].join("\n");
}

/** The shared list wants a category on every row. Nobody reads this one. */
const ACCOUNT_CATEGORY = "Interest";

const ACCOUNT_CONTRACT =
    '{"merchantName": string | null, "domain": string | null, "domainConfidence": "high" | "medium" | "low", "alternateDomain": string | null, "categoryName": null, "tags": []}';

const ACCOUNT_INSTRUCTIONS = [
    "Find the company behind name. Someone said they keep an account there, so it is a bank, card, wallet, payments, remittance, investment, crypto or installments app or company. regionCode and locale say where they probably live, but the company may be from another country.",
    "A phone wrote the name down from speech, so it may be misspelled the way it sounds (Revoluto for Revolut).",
    "If name is not a company but a plain word for money or its purpose, a person or a nickname, skip search and return null for merchantName and domain.",
    "Search for the name with words for what it is, e.g. 'Zinli billetera digital'. Stop after one search when a result URL is on the company's own site. Otherwise search once more, for the spelling the results suggest or with site: on its likely domain.",
    "Use only the result URLs as evidence. A domain in the query or a snippet is never proof. Exclude app stores, directories, social networks, articles, comparison sites and parent groups.",
    `Respond with ONLY one JSON object, no markdown fence, no other text, shaped exactly as: ${ACCOUNT_CONTRACT}.`,
    "Set merchantName to the name as the company writes it, and domain to the bare domain of its own site copied from a result. Use high confidence when that site offers accounts, cards or a wallet under this name, and medium when the name only sounds like it. If several companies fit equally well, or none does, return null for both with low confidence.",
    "If the results show another official site of the same company, put its bare domain in alternateDomain. Otherwise use null. Never search just for it.",
].join("\n");

function extractJsonCandidate(text: string): string | null {
    const fenced = text.match(FENCED_JSON);
    if (fenced?.[1]) {
        return fenced[1].trim();
    }
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start === -1 || end === -1 || end < start) {
        return null;
    }
    return text.slice(start, end + 1);
}

function parseGroundedOutput(text: string): typeof GroundedOutput.Type {
    const jsonText = extractJsonCandidate(text);
    if (jsonText === null) {
        return UNPARSEABLE_GROUNDED_OUTPUT;
    }
    let raw: unknown;
    try {
        raw = JSON.parse(jsonText);
    } catch {
        return UNPARSEABLE_GROUNDED_OUTPUT;
    }
    return Option.getOrElse(decodeGroundedOutput(raw), () => UNPARSEABLE_GROUNDED_OUTPUT);
}

export interface GroundedAnswer {
    categoryName: string | null;
    parentCategoryName: string | null;
    domain: string | null;
    emoji: string | null;
    merchantName: string | null;
    tags: string[];
}

export interface GroundedCallOutcome {
    answer: GroundedAnswer;
    /** False when the reply made no sense or no search came back: finding nothing then says nothing. */
    answered: boolean;
    candidate: KnowledgeCandidate & { merchantName: string | null };
    inputTokens: number;
    outputTokens: number;
    searchCalls: number;
    sources: readonly Source[];
}

export interface GroundedResult {
    answer: GroundedAnswer;
    answered: boolean;
    modelId: string;
}

export class GroundedLookupError extends Schema.TaggedError<GroundedLookupError>()("GroundedLookupError", {
    cause: Schema.Defect(),
    message: Schema.String.pipe(Schema.withConstructorDefault(Effect.succeed("The grounded lookup model call failed"))),
}) {}

const SERVICE_HOST = /^(?:delivery|order|orders|pedidos|reservas|shop|store|tienda)\./;
const LEADING_ARTICLE = /^(?:el|la|los|las|the) /;

function merchantParent(site: string, merchantName: string) {
    if (!SERVICE_HOST.test(site)) {
        return null;
    }
    const parent = sanitizeDomain(site.replace(SERVICE_HOST, ""));
    const label = parent?.split(".")[0]?.replaceAll("-", "");
    const brand = merchantKey(merchantName);
    return label &&
        label.length >= 4 &&
        (label === brand.replaceAll(" ", "") || label === brand.replace(LEADING_ARTICLE, "").replaceAll(" ", ""))
        ? parent
        : null;
}

type LogoChecker = (domain: string) => Effect.Effect<LogoCheck>;

/** One model call with its searches, and the site its results prove. */
const askForSite = Effect.fn("GroundedLookup.askForSite")(function* askForSite(
    model: TextModel,
    args: GroundedRunArgs,
    canonicalCategories: readonly string[],
    check: LogoChecker,
    secondLook: boolean
) {
    const forAccount = args.accountScope !== undefined;
    const data = {
        ...merchantData(args),
        canonicalCategories,
        catalogSite: forAccount ? undefined : catalogSearchHint(args.name, args.currency),
    };
    const { locale, name: company, regionCode } = data;
    const called = yield* generateGrounded(model, {
        maxSearches: SEARCHES_PER_LOOK,
        maxTurns: GROUNDED_MAX_TURNS,
        messages: [
            { content: encodePromptData(forAccount ? { locale, name: company, regionCode } : data), role: "user" },
        ],
        regionCode: searchCountry(args),
        system: forAccount
            ? ACCOUNT_INSTRUCTIONS
            : groundedInstructions(data, data.catalogSite !== undefined, secondLook),
        timeout: GROUNDED_REQUEST_TIMEOUT_MS,
    }).pipe(Effect.mapError((cause) => new GroundedLookupError({ cause })));
    if (Option.isNone(called)) {
        return yield* new GroundedLookupError({ cause: new Error(`${model.provider} has no web search`) });
    }
    const result = called.value;

    const output = parseGroundedOutput(result.text);

    const merchantName = groundedMerchantName(args.name, output.merchantName ?? null);
    let domain: string | null = null;
    let answerSite: string | null = null;
    if (merchantName !== null && (output.domainConfidence === "high" || output.domainConfidence === "medium")) {
        const supported = (site: string) => result.sources.some(({ url }) => corroborates(site, url));
        const sites = new Set(
            [output.domain, output.alternateDomain ?? null]
                .map(sanitizeDomain)
                .filter((site): site is string => site !== null && supported(site))
        );
        // A corporate site may have no icon even when search also found the catalog storefront.
        const hint = data.catalogSite;
        if (
            sites.size === 1 &&
            hint &&
            merchantKey(hint.name) === merchantKey(merchantName) &&
            supported(hint.domain)
        ) {
            sites.add(hint.domain);
        }
        // A merchant's order subdomain can lack an icon. Never fall back to a third-party platform's logo.
        if (sites.size === 1) {
            const [site] = sites;
            const parent = site && merchantParent(site, merchantName);
            if (parent && supported(parent)) {
                sites.add(parent);
            }
        }
        for (const site of sites) {
            const logo = yield* check(site);
            if (logo === "found") {
                domain = site;
                break;
            }
            if (logo === "unknown") {
                answerSite ??= site;
            }
        }
        // The phone asks for the picture itself, so a check that failed is no reason to drop the site.
        answerSite = domain ?? answerSite;
    }
    return { answerSite, domain, merchantName, output, result };
});

const compactName = (name: string | null) => merchantKey(name ?? "").replaceAll(" ", "");

function sameBusiness(asked: string | null, found: string | null): boolean {
    const a = compactName(asked);
    const b = compactName(found);
    return a !== "" && b !== "" && (a.includes(b) || b.includes(a));
}

export const runGroundedLookupCall = Effect.fn("GroundedLookup.runCall")(function* runGroundedLookupCall(
    model: TextModel,
    args: GroundedRunArgs,
    check: LogoChecker = checkLogo
) {
    const forAccount = args.accountScope !== undefined;
    const canonicalCategories = CANONICAL_CATEGORY_NAMES[args.income ? "income" : "expense"];
    const first = yield* askForSite(model, args, canonicalCategories, check, false);
    const { merchantName, output } = first;
    // The model often names a brand it knows without searching, which proves no site. Only that name goes out again,
    // never the rest of what the person wrote. A second look after a real search found nothing more in tests.
    const retried =
        forAccount || merchantName === null || first.result.searches > 0
            ? null
            : yield* askForSite(model, { ...args, name: merchantName }, canonicalCategories, check, true).pipe(
                  Effect.catchTags({ GroundedLookupError: () => Effect.succeed(null) })
              );
    // The category is the first look's, so a site the second found for another business is no answer.
    const { answerSite, domain } =
        retried !== null && sameBusiness(merchantName, retried.merchantName) ? retried : first;
    const looks = retried === null ? [first.result] : [first.result, retried.result];
    const searchCalls = looks.reduce((total, { searches }) => total + searches, 0);
    const categoryName = sanitizeCategoryName(output.categoryName);
    const emoji = sanitizeEmoji(output.emoji ?? null);
    const tags = sanitizeTags(output.tags);

    // A scheduled lookup has no tree. An empty tree still belongs to a person choosing their first category.
    const canonical = args.categoryTree === undefined ? categoryName : sanitizeCategoryName(output.canonicalCategory);
    const candidate = {
        categoryName: forAccount ? ACCOUNT_CATEGORY : (canonicalCategories.find((name) => name === canonical) ?? null),
        // The shared list only takes a merchant's site once its logo was seen.
        domain: forAccount ? answerSite : domain,
        emoji,
        // Other people's lookups read this key, so only a name the model called free of private words is one.
        key:
            output.privateWords !== false && merchantName !== null
                ? knowledgeKey(merchantName, args.currency)
                : args.key,
        merchantName,
        parentCategoryName: null,
        tags,
    };
    const answer: GroundedAnswer = {
        categoryName,
        parentCategoryName: sanitizeCategoryName(output.parentCategoryName),
        domain: answerSite,
        emoji,
        merchantName,
        tags,
    };

    return {
        answer,
        answered: output !== UNPARSEABLE_GROUNDED_OUTPUT && searchCalls > 0,
        candidate,
        inputTokens: looks.reduce((total, look) => total + look.inputTokens, 0),
        outputTokens: looks.reduce((total, look) => total + look.outputTokens, 0),
        searchCalls,
        sources: looks.flatMap(({ sources }) => sources),
    };
});

const groundingModel = Effect.fn("GroundedLookup.model")(function* groundingModel(
    ctx: GroundedLookupCtx,
    distinctId: string | undefined
) {
    const resolved = yield* resolveTextModel(route({ feature: "grounded_lookup" }));
    return resolved.pipe(
        Option.map((model) => traceModel(ctx, model, { distinctId })),
        Option.getOrUndefined
    );
});

export type GroundedLookupCtx = Pick<ActionCtx, "runQuery" | "runMutation" | "runAction" | "meta" | "scheduler">;

export const groundedCharge = Effect.fn("GroundedLookup.charge")(function* groundedCharge() {
    const config = yield* budgetConfig();
    const count = yield* estimateMicros();
    // The limiter throws if even one charge exceeds a shard's capacity, including a zero budget.
    return count > config.rate / config.shards ? null : { config, count };
});

export const groundedAnswer: (
    ctx: GroundedLookupCtx,
    args: GroundedRunArgs,
    grounding?: TextModel
) => Effect.Effect<GroundedResult | null> = Effect.fn("GroundedLookup.groundedAnswer")(function* groundedAnswer(
    ctx: GroundedLookupCtx,
    args: GroundedRunArgs,
    grounding?: TextModel
) {
    const model = grounding ?? (yield* groundingModel(ctx, args.distinctId));
    if (model?.webSearch === undefined) {
        return null;
    }
    const charge = yield* groundedCharge();
    if (charge === null) {
        return null;
    }
    const budget = yield* Effect.promise(() => rateLimiter.limit(ctx, "groundedBudgetMicros", charge));
    if (!budget.ok) {
        return null;
    }

    const { modelId } = model;

    const called = yield* runGroundedLookupCall(model, args).pipe(
        Effect.map(Option.some),
        Effect.catchTags({
            GroundedLookupError: ({ cause }) =>
                Console.warn(
                    "[groundedLookup] model call failed",
                    cause instanceof Error ? cause.name : "unknown"
                ).pipe(Effect.as(Option.none<GroundedCallOutcome>())),
        })
    );
    if (Option.isNone(called)) {
        const at = yield* Clock.currentTimeMillis;
        yield* Effect.promise(() =>
            ctx.runMutation(internal.groundedSpend.record, {
                actualMicros: 0,
                at,
                chargedMicros: charge.count,
                inputTokens: 0,
                outputTokens: 0,
                published: false,
                searchCalls: 0,
            })
        );
        return null;
    }
    const outcome = called.value;
    const { candidate } = outcome;
    const { categoryName, domain } = candidate;
    const { accountScope } = args;
    // What someone called their account is private, also when the answer repeats it.
    const isPublic =
        accountScope === undefined || (domain !== null && isNameOfSite(candidate.merchantName ?? "", domain));
    const published = isPublic && shouldPublish(candidate, outcome.sources);
    const keys =
        accountScope === undefined
            ? [
                  candidate.key,
                  ...knowledgeKeys(
                      candidate.key === args.key ? args.name : (candidate.merchantName ?? ""),
                      args.currency,
                      candidate.merchantName
                  ),
              ]
            : knowledgeKeys(candidate.merchantName ?? "", accountScope);
    if (published && domain !== null && categoryName !== null) {
        const resolvedAt = yield* Clock.currentTimeMillis;
        yield* Effect.promise(() =>
            ctx.runMutation(internal.merchantKnowledge.record, {
                categoryName,
                domain,
                emoji: candidate.emoji,
                keys: keys.filter(isKnowledgeKey),
                merchantName: candidate.merchantName ?? undefined,
                modelId,
                parentCategoryName: null,
                resolvedAt,
                source: "web",
                tags: accountScope === undefined ? [...candidate.tags] : [],
                tagLanguage: tagLanguage(args.locale),
            })
        );
    }

    const actualMicros = yield* measureMicros(
        { inputTokens: outcome.inputTokens, outputTokens: outcome.outputTokens },
        outcome.searchCalls
    );
    const at = yield* Clock.currentTimeMillis;
    yield* Effect.promise(() =>
        ctx.runMutation(internal.groundedSpend.record, {
            actualMicros,
            at,
            chargedMicros: charge.count,
            inputTokens: outcome.inputTokens,
            outputTokens: outcome.outputTokens,
            published,
            searchCalls: outcome.searchCalls,
        })
    );
    const result: GroundedResult = { answer: outcome.answer, answered: outcome.answered, modelId };
    return result;
}, Effect.orDie);

export const runGroundedLookup: (
    ctx: GroundedLookupCtx,
    args: GroundedRunArgs,
    grounding?: TextModel
) => Effect.Effect<void> = Effect.fn("GroundedLookup.run")(function* runGroundedLookup(
    ctx: GroundedLookupCtx,
    args: GroundedRunArgs,
    grounding?: TextModel
) {
    const perKey = yield* Effect.promise(() => rateLimiter.limit(ctx, "groundedPerKey", { key: args.key }));
    if (!perKey.ok) {
        return;
    }
    yield* groundedAnswer(ctx, args, grounding);
});
