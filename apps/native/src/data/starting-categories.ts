import { seedsToRestore } from "@outlayr/money/category-rules";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import { isBoolean, isString } from "effect/Predicate";
import * as Schema from "effect/Schema";

import type { Database } from "@/db/client";
import { budgetPlans, budgets, categories, transactions, transactionSplits } from "@/db/schema";
import { transaction } from "@/db/transaction";
import type { Language } from "@/i18n/languages";

import { readAccountLog } from "./adoption-engine-core";
import { Meta } from "./app-meta-core";
import { seededRows } from "./categories-core";
import type { PullFn } from "./sync-engine-core";
import { getSyncAccountSubject, getSyncCursor, outboxPendingCount } from "./sync-outbox-core";

export class StartingCategoriesError extends Schema.TaggedError<StartingCategoriesError>()("StartingCategoriesError", {
    cause: Schema.Defect(),
}) {
    override get message(): string {
        return "Settling the starting categories failed";
    }
}

const failed = (cause: unknown) => new StartingCategoriesError({ cause });

const query = <A>(run: () => PromiseLike<A>) => Effect.tryPromise({ catch: failed, try: run });

// Older than any edit, so a rename, an order or a delete still waiting on another device wins over a row put back here.
const OLDEST = new Date(0);

/**
 * Called before a ledger is queued for an account it joins. What nobody chose must not beat an edit another device
 * made earlier and has not sent, so it goes up as the oldest version.
 */
export const yieldUnedited = Effect.fn("StartingCategories.yieldUnedited")(function* yieldUnedited(db: Database) {
    const ids = seededRows("en", OLDEST).map((seed) => seed.id);
    yield* query(() =>
        db
            .update(categories)
            .set({ updatedAt: OLDEST })
            .where(
                and(
                    inArray(categories.id, ids),
                    isNull(categories.deletedAt),
                    eq(categories.updatedAt, categories.dateCreated)
                )
            )
    );
});

const liveReferences = Effect.fn("StartingCategories.liveReferences")(function* liveReferences(
    db: Database,
    ids: readonly string[]
) {
    const found = yield* Effect.all([
        ...[transactions, transactionSplits, budgets, budgetPlans].map((table) =>
            query(() =>
                db
                    .selectDistinct({ id: table.categoryId })
                    .from(table)
                    .where(and(inArray(table.categoryId, ids), isNull(table.deletedAt)))
            )
        ),
        query(() =>
            db
                .selectDistinct({ id: categories.parentId })
                .from(categories)
                .where(and(inArray(categories.parentId, ids), isNull(categories.deletedAt)))
        ),
    ]);
    return new Set(found.flat().map((row) => row.id));
});

/**
 * Builds before this one signed an untouched phone in without uploading its starting categories, and the next phone
 * then replaced its own with none. The account's own log says which it never held; the rest is left alone.
 */
export const settleStartingCategories = Effect.fn("StartingCategories.settle")(function* settleStartingCategories(
    db: Database,
    pull: PullFn,
    language: Language
) {
    if ((yield* Meta.get(db, "startingCategoriesSettled")) || (yield* outboxPendingCount(db)) > 0) {
        return;
    }
    const account = yield* getSyncAccountSubject(db);
    // Rules and saved views name categories inside a setting this app does not store, so settings are read raw.
    const log = [...(yield* readAccountLog(pull, ["categories", "appMeta"])).values()];
    const held = log.flatMap(({ deletedAt, fields, localId, table }) =>
        table === "categories"
            ? [
                  {
                      customName: fields.customName === true,
                      id: localId,
                      income: isBoolean(fields.income) && fields.income,
                      live: deletedAt === null,
                      name: isString(fields.name) ? fields.name : null,
                      preset: isString(fields.preset) ? fields.preset : null,
                  },
              ]
            : []
    );
    // References are read from this phone, so it must hold everything the log had when it was read.
    const newer = yield* pull({ cursor: yield* getSyncCursor(db), limit: 1 });
    if (newer === null || newer.rows.length > 0) {
        return;
    }
    const settings = log.flatMap(({ fields, table }) =>
        table === "appMeta" && isString(fields.value) ? [fields.value] : []
    );
    const seeds = seededRows(language, OLDEST);
    const ids = seeds.map((seed) => seed.id);
    const referenced = yield* liveReferences(db, ids);
    const mine = yield* query(() =>
        db.select({ id: categories.id }).from(categories).where(inArray(categories.id, ids))
    );
    const owed = seedsToRestore(
        seeds,
        held,
        (id) => referenced.has(id) || settings.some((value) => value.includes(id)),
        (id) => mine.some((row) => row.id === id)
    );
    yield* transaction(
        db,
        Effect.gen(function* write() {
            // The person may have edited, signed out or switched accounts while the log was read.
            if ((yield* outboxPendingCount(db)) > 0 || (yield* getSyncAccountSubject(db)) !== account) {
                return;
            }
            if (owed.length > 0) {
                // A row this phone already has goes up as the person left it, and as the oldest if they never did.
                yield* query(() =>
                    db
                        .insert(categories)
                        .values(owed)
                        .onConflictDoUpdate({
                            set: {
                                updatedAt: sql`CASE WHEN ${categories.updatedAt} = ${categories.dateCreated} THEN excluded."updatedAt" ELSE ${categories.updatedAt} END`,
                            },
                            target: categories.id,
                        })
                );
            }
            // One left out while this phone still offers it is sent once the person uses it.
            const known = new Set([...held, ...owed].map((row) => row.id));
            if (mine.every((row) => known.has(row.id))) {
                yield* Meta.set(db, "startingCategoriesSettled", true);
            }
        }),
        failed
    );
});
