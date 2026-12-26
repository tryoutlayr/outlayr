import type { RateLimitConfig } from "@convex-dev/rate-limiter";
import { FREE_CAPTURES } from "@outlayr/money/capture-allowance";
import { ConvexError } from "convex/values";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { FunctionImpl, GroupImpl } from "./_generated/server";
import { MutationCtx, QueryCtx } from "./_generated/services";
import { isGuest, liveIdentity } from "./lib/auth";
import { FREE_CAPTURE_CONFIG, readMonth, RETRY_MS, settle, snapshot, syncEntries } from "./lib/captureUsage";
import { fixedBurst, perUserBurst } from "./lib/limits";
import { reader } from "./limits";
import spec from "./limits.spec";
import { isPro } from "./revenuecat";

// Builds from before unlimited Pro read `captures.capacity` unguarded, so Pro still gets a bucket that never drains.
const LEGACY_PRO_CAPTURES = {
    capacity: 500,
    kind: "fixed window",
    period: FREE_CAPTURE_CONFIG.period,
    rate: 500,
    ts: 0,
    value: 500,
} as const;

const mine = FunctionImpl.make(
    spec,
    "mine",
    Effect.fn("Limits.mine")(function* mine({ accountId }) {
        const ctx = yield* QueryCtx;
        const identity = yield* liveIdentity(ctx);
        if (identity === null || (accountId !== undefined && identity.subject !== accountId)) {
            return null;
        }
        const pro = yield* isPro(ctx, identity.subject);
        const read = (name: string, config: RateLimitConfig) =>
            Effect.promise(() => reader.getValue(ctx, name, { config, key: identity.tokenIdentifier })).pipe(
                Effect.map((state) => ({
                    capacity: state.config.capacity ?? state.config.rate,
                    kind: state.config.kind,
                    period: state.config.period,
                    rate: state.config.rate,
                    ts: state.ts,
                    value: state.value,
                }))
            );
        const now = yield* Clock.currentTimeMillis;
        const [month, csvImport, enrichment, receiptScan, voiceEntry] = yield* Effect.all(
            [
                Effect.promise(() => readMonth(ctx, identity, now)),
                read("csvImportPerUser", yield* perUserBurst("csvImport", true)),
                read("enrichmentPerUser", fixedBurst("enrichment", pro)),
                read("receiptScanPerUser", yield* perUserBurst("receiptScan", pro)),
                read("voiceEntryPerUser", yield* perUserBurst("voiceEntry", pro)),
            ],
            { concurrency: "unbounded" }
        );
        const captures = pro
            ? LEGACY_PRO_CAPTURES
            : {
                  capacity: FREE_CAPTURES,
                  kind: "fixed window" as const,
                  period: month.resetsAt - month.startsAt,
                  rate: FREE_CAPTURES,
                  ts: month.startsAt,
                  value: Math.max(0, FREE_CAPTURES - month.used),
              };
        return {
            automaticEntries: snapshot(month),
            captures,
            csvImport: pro ? csvImport : null,
            enrichment,
            pro,
            receiptScan,
            voiceEntry,
        };
    }, Effect.orDie)
);

const syncAutomaticEntries = FunctionImpl.make(
    spec,
    "syncAutomaticEntries",
    Effect.fn("Limits.syncAutomaticEntries")(function* syncAutomaticEntries(args) {
        const ctx = yield* MutationCtx;
        const identity = yield* liveIdentity(ctx);
        if (!identity || isGuest(identity) || identity.subject !== args.accountId) {
            return yield* Effect.die(new ConvexError("Account mismatch"));
        }
        const now = yield* Clock.currentTimeMillis;
        return yield* Effect.promise(() => syncEntries(ctx, identity, args, now));
    }, Effect.orDie)
);

const settleAttempt = FunctionImpl.make(
    spec,
    "settle",
    Effect.fn("Limits.settle")(function* settleAttempt({ attemptId, confirmed }) {
        const ctx = yield* MutationCtx;
        const now = yield* Clock.currentTimeMillis;
        yield* Effect.promise(() => settle(ctx, attemptId, confirmed, now));
        return null;
    }, Effect.orDie)
);

const closeMonth = FunctionImpl.make(
    spec,
    "closeMonth",
    Effect.fn("Limits.closeMonth")(function* closeMonth({ monthId }) {
        const { db } = yield* MutationCtx;
        const month = yield* Effect.promise(() => db.get(monthId));
        if (month && month.resetsAt <= (yield* Clock.currentTimeMillis)) {
            yield* Effect.promise(() => db.patch(monthId, { closed: true }));
        }
        return null;
    }, Effect.orDie)
);

const prune = FunctionImpl.make(
    spec,
    "prune",
    Effect.fn("Limits.prune")(function* prune() {
        const { db } = yield* MutationCtx;
        const now = yield* Clock.currentTimeMillis;
        for (const table of ["captureOperations", "captureReservations"] as const) {
            const expired = yield* Effect.promise(() =>
                db
                    .query(table)
                    .withIndex("by_expiresAt", (q) => q.lte("expiresAt", now))
                    .take(500)
            );
            for (const row of expired) {
                yield* Effect.promise(() => db.delete(row._id));
            }
        }
        const months = yield* Effect.promise(() =>
            db
                .query("captureMonths")
                .withIndex("by_resetsAt", (q) => q.lte("resetsAt", now - RETRY_MS))
                .take(500)
        );
        for (const month of months) {
            yield* Effect.promise(() => db.delete(month._id));
        }
        return null;
    }, Effect.orDie)
);

export default GroupImpl.make(spec).pipe(
    Layer.provide(mine),
    Layer.provide(syncAutomaticEntries),
    Layer.provide(settleAttempt),
    Layer.provide(closeMonth),
    Layer.provide(prune),
    GroupImpl.finalize
);
