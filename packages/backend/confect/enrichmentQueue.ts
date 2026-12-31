import { vOnCompleteValidator, Workpool } from "@convex-dev/workpool";
import { resolveTextModel } from "@outlayr/ai/model";
import type { TextModel } from "@outlayr/ai/model";
import { escalation, route } from "@outlayr/model-router/route";
import type { Route } from "@outlayr/model-router/route";
import { knowledgeKey, knowledgeKeys } from "@outlayr/money/merchant-key";
import { v } from "convex/values";
import * as Clock from "effect/Clock";
import type { ConfigError } from "effect/Config";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { components, internal } from "../convex/_generated/api";
import { internalAction, internalMutation } from "../convex/_generated/server";
import type { ActionCtx, MutationCtx } from "../convex/_generated/server";
import type { EnrichmentJobsDoc } from "./_generated/docs";
import type { Id } from "./_generated/id";
import {
    applyToTree,
    BACKGROUND_REQUEST_TIMEOUT_MS,
    catalogMatch,
    rateLimiter,
    runSuggest,
    tagsForHit,
    withSharedSite,
} from "./enrichment";
import { groundedAnswer, groundedCharge } from "./groundedLookup";
import { traceModel } from "./lib/aiTracing";
import type { EnrichmentResult } from "./lib/enrichmentResult";
import { CANONICAL_CATEGORIES, isBusinessName, isKnowledgeKey, isNameOfSite } from "./lib/merchantTrust";
import { runEdge, runTransactionEdge } from "./lib/runEdge";
import { tagLanguage, tagsMissing } from "./merchantKnowledge";

export const MAX_ACK_IDS = 100;
export const MAX_RESULTS = 50;

export const pool = new Workpool(components.enrichmentPool, {
    defaultRetryBehavior: { base: 3, initialBackoffMs: 30_000, maxAttempts: 5 },
    maxParallelism: 10,
    retryActionsByDefault: true,
});

export interface ResolveDeps {
    fast?: (chosen: Route) => Effect.Effect<Option.Option<TextModel>, ConfigError>;
    grounded?: TextModel;
}

type JobCtx = Pick<ActionCtx, "runMutation" | "runQuery" | "runAction" | "meta" | "scheduler">;

export const share = Effect.fn("EnrichmentQueue.share")(function* share(
    ctx: JobCtx,
    row: EnrichmentJobsDoc,
    answer: typeof EnrichmentResult.Type,
    modelId: string
) {
    const { categoryName, domain, merchantName } = answer;
    if (row.person === true) {
        return answer;
    }
    if (categoryName === null || domain === null || merchantName === null || !CANONICAL_CATEGORIES.has(categoryName)) {
        return answer;
    }
    // No search confirmed this name, so the catalog or the site's own address has to.
    const isKnown = catalogMatch(merchantName) !== undefined || isNameOfSite(merchantName, domain);
    if (!isKnown || !isBusinessName(merchantName)) {
        return answer;
    }
    // Everyone reads this list, so what the person wrote around the business stays off it: not in a key, nor in the
    // tags and emoji read from it. Without a language the next reader fills the tags in from the business name.
    const nothingAdded = row.name.trim().toLowerCase() === merchantName.toLowerCase();
    const resolvedAt = yield* Clock.currentTimeMillis;
    yield* Effect.promise(() =>
        ctx.runMutation(internal.merchantKnowledge.record, {
            categoryName,
            domain,
            emoji: nothingAdded ? answer.emoji : null,
            keys: knowledgeKeys(merchantName, row.currency).filter(isKnowledgeKey),
            merchantName,
            modelId,
            parentCategoryName: null,
            resolvedAt,
            source: "model",
            tags: nothingAdded ? [...answer.tags] : [],
            tagLanguage: nothingAdded ? tagLanguage(row.locale) : undefined,
        })
    );
    return answer;
});

// The grounded lookup's own headroom test, so `GROUNDED_BUDGET_MICROS=0` also keeps background jobs off Sonnet.
const budgetState = Effect.fn("EnrichmentQueue.budgetState")(function* budgetState(ctx: JobCtx) {
    const charge = yield* groundedCharge();
    if (charge === null) {
        return "exhausted";
    }
    const { ok } = yield* Effect.promise(() => rateLimiter.check(ctx, "groundedBudgetMicros", charge));
    return ok ? "open" : "exhausted";
});

export const resolveJob = Effect.fn("EnrichmentQueue.resolveJob")(function* resolveJob(
    ctx: JobCtx,
    row: EnrichmentJobsDoc,
    deps: ResolveDeps = {}
) {
    const key = knowledgeKey(row.name, row.currency);
    const distinctId = row.shareAnalytics === true ? row.userId : undefined;
    const now = yield* Clock.currentTimeMillis;
    const cached = yield* Effect.promise(() =>
        ctx.runQuery(internal.merchantKnowledge.lookup, {
            keys: knowledgeKeys(row.name, row.currency),
            language: tagLanguage(row.locale),
            now,
        })
    );
    const resolve =
        deps.fast ??
        ((chosen: Route) =>
            Effect.map(
                resolveTextModel(chosen),
                Option.map((model) => traceModel(ctx, model, { distinctId }))
            ));
    const suggestArgs = {
        categoryTree: row.categoryTree,
        currency: row.currency,
        income: row.income,
        locale: row.locale,
        name: row.name,
        regionCode: row.regionCode,
        timeoutMs: BACKGROUND_REQUEST_TIMEOUT_MS,
    };
    if (cached !== null && (!row.grounded || (cached.source === "web" && cached.merchantName !== undefined))) {
        const answer = applyToTree(row.categoryTree, cached);
        // Filling in the missing tags would write them to the shared row.
        if (row.person === true || !tagsMissing(cached, row.locale)) {
            return answer;
        }
        const model = yield* resolve(route({ feature: "background_suggest" }));
        if (Option.isNone(model)) {
            return answer;
        }
        const tags = yield* tagsForHit(ctx, cached, model.value, suggestArgs);
        return { ...answer, tags: [...tags] };
    }
    // Spent when `suggest` or an earlier job (a retry included) already searched this merchant today.
    const perKey = row.grounded ? yield* Effect.promise(() => rateLimiter.limit(ctx, "groundedPerKey", { key })) : null;
    if (perKey?.ok) {
        const deep = yield* groundedAnswer(
            ctx,
            {
                categoryTree: row.categoryTree,
                currency: row.currency,
                distinctId,
                income: row.income,
                key,
                locale: row.locale,
                name: row.name,
                regionCode: row.regionCode,
            },
            deps.grounded
        );
        const found = deep?.answer ?? null;
        if (found !== null && (found.categoryName !== null || found.domain !== null || found.merchantName !== null)) {
            // groundedAnswer already made the publication decision using the independent canonical category.
            return yield* withSharedSite(ctx, applyToTree(row.categoryTree, found), row.currency);
        }
    }
    const request = { budget: yield* budgetState(ctx), feature: "background_suggest" } as const;
    const suggest = Effect.fn("EnrichmentQueue.suggest")(function* suggest(chosen: Route) {
        const resolved = yield* resolve(chosen);
        if (Option.isNone(resolved)) {
            return null;
        }
        const model = resolved.value;
        const { grounding: _grounding, ...answer } = yield* runSuggest(model, suggestArgs);
        return { answer, modelId: model.modelId };
    });
    const firstTry = yield* suggest(route(request));
    if (firstTry === null) {
        return null;
    }
    const second = escalation(request, firstTry.answer);
    const retry =
        second === null
            ? null
            : yield* suggest(second).pipe(Effect.catchTags({ ModelCallError: () => Effect.succeed(null) }));
    const final = retry ?? firstTry;
    const shared = yield* share(ctx, row, final.answer, final.modelId);
    return yield* withSharedSite(ctx, shared, row.currency);
});

const workJob: (ctx: ActionCtx, jobId: Id<"enrichmentJobs">) => Effect.Effect<null> = Effect.fn("EnrichmentQueue.work")(
    function* workJob(ctx: ActionCtx, jobId: Id<"enrichmentJobs">) {
        const row = yield* Effect.promise(() => ctx.runQuery(internal.enrichmentQueue.job, { jobId }));
        if (row === null || row.status !== "queued") {
            return null;
        }
        const result = yield* resolveJob(ctx, row).pipe(
            // Thrown so the pool retries. The cause stays out: it can quote the answer, and Convex logs what is thrown.
            Effect.catchTags({ ModelCallError: ({ message }) => Effect.die(new Error(message)) })
        );
        yield* Effect.promise(() => ctx.runMutation(internal.enrichmentQueue.finish, { jobId, result }));
        return null;
    },
    Effect.orDie
);

export const work = internalAction({
    args: { jobId: v.id("enrichmentJobs") },
    handler: (ctx, args) => runEdge(workJob(ctx, args.jobId)),
    returns: v.null(),
});

const failUnsettled = Effect.fn("EnrichmentQueue.settled")(function* failUnsettled(
    ctx: MutationCtx,
    jobId: Id<"enrichmentJobs">
) {
    const row = yield* Effect.promise(() => ctx.db.get("enrichmentJobs", jobId));
    if (row?.status === "queued") {
        yield* Effect.promise(() => ctx.db.patch("enrichmentJobs", row._id, { status: "failed" }));
    }
    return null;
});

export const settled = internalMutation({
    args: vOnCompleteValidator(v.object({ jobId: v.id("enrichmentJobs") })),
    handler: (ctx, args) => runTransactionEdge(failUnsettled(ctx, args.context.jobId)),
    returns: v.null(),
});
