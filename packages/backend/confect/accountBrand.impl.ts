import { route } from "@outlayr/model-router/route";
import type { UserIdentity } from "convex/server";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { FunctionImpl, GroupImpl } from "./_generated/server";
import { ActionCtx, QueryRunner } from "./_generated/services";
import { accountKeys, accountScope } from "./accountBrand";
import spec from "./accountBrand.spec";
import { rateLimiter, sanitizeLocale, sanitizeRegionCode } from "./enrichment";
import enrichmentSpec from "./enrichment.spec";
import { groundedAnswer } from "./groundedLookup";
import { openAiGateFor, proOnly, refuse, withinLimit } from "./lib/aiGate";
import { liveIdentity } from "./lib/auth";
import { refsTo } from "./lib/refsTo";
import merchantKnowledgeSpec from "./merchantKnowledge.spec";

const refs = refsTo({ enrichment: enrichmentSpec, merchantKnowledge: merchantKnowledgeSpec });

const NOT_FOUND = { answered: true, brand: null };
const NOT_ASKED = { answered: false, brand: null };

const find = FunctionImpl.make(
    spec,
    "find",
    Effect.fn("AccountBrand.find")(
        function* find(args) {
            const ctx = yield* ActionCtx;
            const caller = yield* liveIdentity(ctx);
            const company = args.company.trim();
            const regionCode = sanitizeRegionCode(args.regionCode);
            const scope = accountScope(regionCode);
            const keys = accountKeys(company, scope);
            if (caller === null) {
                return NOT_ASKED;
            }
            if (keys === null) {
                return NOT_FOUND;
            }
            const { runQuery } = yield* QueryRunner;
            const known = yield* runQuery(refs.internal.merchantKnowledge.lookup, {
                keys,
                now: yield* Clock.currentTimeMillis,
            });
            // Only a search confirms a website. The other sources are a guess of a model or of one person.
            if (known?.source === "web") {
                return { answered: true, brand: { domain: known.domain, name: known.merchantName ?? company } };
            }
            if (!args.groundedLookup) {
                return NOT_ASKED;
            }
            const [key] = keys;
            const { distinctId, model } = yield* openAiGateFor(ctx, caller, {
                admit: Effect.fn("AccountBrand.admit")(function* admit(person: UserIdentity) {
                    yield* proOnly(ctx, person);
                    if (!(yield* runQuery(refs.internal.enrichment.groundedConsent, {}))) {
                        return yield* refuse("notConfigured");
                    }
                    yield* withinLimit(() =>
                        rateLimiter.limit(ctx, "groundedPerUser", { key: person.tokenIdentifier })
                    );
                    yield* withinLimit(() => rateLimiter.limit(ctx, "groundedPerKey", { key }));
                }),
                args,
                route: route({ feature: "grounded_lookup" }),
            });
            const result = yield* groundedAnswer(
                ctx,
                {
                    accountScope: scope,
                    distinctId,
                    income: true,
                    key,
                    locale: sanitizeLocale(args.locale),
                    name: company,
                    regionCode,
                },
                model
            );
            if (result === null || !result.answered) {
                // Nothing was learned, so it must not use up the one search a day this company gets.
                yield* Effect.promise(() => rateLimiter.reset(ctx, "groundedPerKey", { key }));
                return NOT_ASKED;
            }
            const { domain, merchantName } = result.answer;
            return domain === null || merchantName === null
                ? NOT_FOUND
                : { answered: true, brand: { domain, name: merchantName } };
        },
        Effect.catchTags({ AiRefused: () => Effect.succeed(NOT_ASKED) }),
        Effect.orDie
    )
);

export default GroupImpl.make(spec).pipe(Layer.provide(find), GroupImpl.finalize);
