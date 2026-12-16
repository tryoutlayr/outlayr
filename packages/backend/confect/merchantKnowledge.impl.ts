import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { FunctionImpl, GroupImpl } from "./_generated/server";
import { DatabaseReader, DatabaseWriter } from "./_generated/services";
import merchantKnowledgeTable from "./_generated/tables/merchantKnowledge";
import { MODEL_TTL_MS, WEB_TTL_MS } from "./lib/merchantTrust";
import { expiresAt, MAX_KEYS, sourceOf, tagsFit } from "./merchantKnowledge";
import spec from "./merchantKnowledge.spec";

const findByKey = Effect.fn("MerchantKnowledge.findByKey")(function* findByKey(key: string) {
    const reader = yield* DatabaseReader;
    return yield* reader
        .table(merchantKnowledgeTable)
        .get("by_key", key)
        .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));
});

const findKnowledge = Effect.fn("MerchantKnowledge.findKnowledge")(function* findKnowledge(
    keys: readonly string[],
    now: number,
    language?: string
) {
    // The keys are tried in order of trust, raw name first, and the first live row answers.
    for (const key of keys.slice(0, MAX_KEYS)) {
        const row = yield* findByKey(key);
        if (row !== null && expiresAt(row) > now) {
            return {
                categoryName: row.categoryName,
                domain: row.domain,
                emoji: row.emoji,
                key: row.key,
                merchantName: row.merchantName,
                modelId: row.modelId,
                parentCategoryName: row.parentCategoryName,
                resolvedAt: row.resolvedAt,
                source: sourceOf(row),
                tagLanguage: row.tagLanguage,
                tags: tagsFit(row, language) ? row.tags : [],
            };
        }
    }
    return null;
});

const lookup = FunctionImpl.make(
    spec,
    "lookup",
    Effect.fn("MerchantKnowledge.lookup")(function* lookup(args) {
        return yield* findKnowledge(args.keys, args.now, args.language);
    }, Effect.orDie)
);

const lookupMany = FunctionImpl.make(
    spec,
    "lookupMany",
    Effect.fn("MerchantKnowledge.lookupMany")(function* lookupMany(args) {
        return yield* Effect.all(
            args.keyLists.map((keys) => findKnowledge(keys, args.now)),
            { concurrency: "unbounded" }
        );
    }, Effect.orDie)
);

const record = FunctionImpl.make(
    spec,
    "record",
    Effect.fn("MerchantKnowledge.record")(function* record({ keys, ...args }) {
        const writer = yield* DatabaseWriter;
        const row = {
            ...args,
            // Convex drops an undefined argument, so a patch would otherwise keep the old tags' language.
            tagLanguage: args.tagLanguage,
            expiresAt: args.resolvedAt + (args.source === "model" ? MODEL_TTL_MS : WEB_TTL_MS),
        };
        // One indexed point read and write per key, inside one transaction.
        for (const key of keys.slice(0, MAX_KEYS)) {
            const existing = yield* findByKey(key);
            if (existing === null) {
                yield* writer.table(merchantKnowledgeTable).insert({ ...row, key });
            } else if (
                args.source === "web" ||
                (args.source === "model" && (sourceOf(existing) === "model" || expiresAt(existing) <= args.resolvedAt))
            ) {
                yield* writer.table(merchantKnowledgeTable).patch(existing._id, { ...row, key });
            }
        }
        return null;
    }, Effect.orDie)
);

// Tags only: the category, domain and expiry the row was trusted for stay as they were.
const recordTags = FunctionImpl.make(
    spec,
    "recordTags",
    Effect.fn("MerchantKnowledge.recordTags")(function* recordTags(args) {
        const writer = yield* DatabaseWriter;
        const existing = yield* findByKey(args.key);
        // Another reader in this language may have filled it since this one looked.
        if (existing !== null && !tagsFit(existing, args.tagLanguage)) {
            yield* writer
                .table(merchantKnowledgeTable)
                .patch(existing._id, { tagLanguage: args.tagLanguage, tags: [...args.tags] });
        }
        return null;
    }, Effect.orDie)
);

const purge = FunctionImpl.make(
    spec,
    "purge",
    Effect.fn("MerchantKnowledge.purge")(function* purge(args) {
        const writer = yield* DatabaseWriter;
        const existing = yield* findByKey(args.key);
        if (existing !== null) {
            yield* writer.table(merchantKnowledgeTable).delete(existing._id);
        }
        return null;
    }, Effect.orDie)
);

export default GroupImpl.make(spec).pipe(
    Layer.provide(lookup),
    Layer.provide(lookupMany),
    Layer.provide(record),
    Layer.provide(recordTags),
    Layer.provide(purge),
    GroupImpl.finalize
);
