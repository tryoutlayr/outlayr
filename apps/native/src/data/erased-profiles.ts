import { and, eq, gte, isNotNull, isNull, sql } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import type { Database } from "@/db/client";
import { categories, profiles } from "@/db/schema";
import { transaction } from "@/db/transaction";
import { runtimeLanguage, translateNow } from "@/i18n/runtime";

import { Meta } from "./app-meta-core";
import { seededRows } from "./categories-core";
import { capturedAt, emptiedAt, notePhotosIn } from "./erased-traces";
import { openProfileLedger, profileLedgerFileExists } from "./profile-ledger-files";
import { awaitedMaker, getSyncAccountSubject } from "./sync-outbox-core";
import { LEDGER_TABLES, SYNCED_SPECS } from "./sync-tables";
import { NO_LOOK } from "./whole-erase";

class ErasedProfileError extends Schema.TaggedError<ErasedProfileError>()("ErasedProfileError", {
    cause: Schema.Defect(),
}) {}

const failed = (cause: unknown) => new ErasedProfileError({ cause });
const query = <A>(run: () => PromiseLike<A>) => Effect.tryPromise({ catch: failed, try: run });

/** Whether the person put something in this ledger since. What the server refuses of it leaves with the next sync. */
export const isUsedSince = Effect.fn("ErasedProfiles.isUsedSince")(function* isUsedSince(db: Database, since: number) {
    const held = yield* Meta.get(db, "autologWaiting");
    if (held.some((write) => (capturedAt(write) ?? 0) >= since)) {
        return true;
    }
    for (const name of LEDGER_TABLES) {
        const { deletedAt, id, table, updatedAt } = SYNCED_SPECS[name];
        const rows = yield* query(() =>
            db
                .select({ id })
                .from(table)
                .where(and(gte(updatedAt, new Date(since)), deletedAt === null ? undefined : isNull(deletedAt)))
                .limit(1)
        );
        if (rows.length > 0) {
            return true;
        }
    }
    return false;
});

/**
 * Leaves the profile in the list as a new one: how it looked was erased, what is in it since then was not. `erasedAt`
 * is on the server's clock, which its tombstone goes by, and this phone's can be behind it.
 */
export const reviveProfile = Effect.fn("ErasedProfiles.revive")(function* reviveProfile(
    registry: Database,
    id: string,
    erasedAt: number
) {
    const now = yield* DateTime.nowAsDate;
    const after = (at: number) => new Date(Math.max(now.getTime(), at + 1));
    yield* transaction(
        registry,
        Effect.gen(function* revive() {
            const [row] = yield* query(() => registry.select().from(profiles).where(eq(profiles.id, id)));
            if (row === undefined) {
                return;
            }
            yield* query(() =>
                registry
                    .update(profiles)
                    .set({
                        ...NO_LOOK,
                        dateCreated: now,
                        deletedAt: null,
                        name: translateNow("sharing.profile.title"),
                        restoredAt: after(Math.max(erasedAt, row.deletedAt?.getTime() ?? 0)),
                        updatedAt: after(row.updatedAt.getTime()),
                    })
                    .where(eq(profiles.id, id))
            );
        }),
        failed
    );
});

// Only an erase takes the name of a category.
const isEmptied = and(isNotNull(categories.deletedAt), isNull(categories.name));

/** Gives an erased ledger the categories a new one starts with. One changed or deleted since stays as it is. */
export const putBackStarters = Effect.fn("ErasedProfiles.putBackStarters")(function* putBackStarters(ledger: Database) {
    const emptied = yield* query(() => ledger.select({ id: categories.id }).from(categories).where(isEmptied).limit(1));
    if (emptied.length === 0) {
        return;
    }
    const rows = seededRows(runtimeLanguage(), yield* DateTime.nowAsDate);
    yield* query(() =>
        ledger
            .insert(categories)
            .values(rows)
            .onConflictDoUpdate({
                set: {
                    color: sql`excluded.color`,
                    dateCreated: sql`excluded.dateCreated`,
                    deletedAt: null,
                    icon: sql`excluded.icon`,
                    income: sql`excluded.income`,
                    name: sql`excluded.name`,
                    preset: sql`excluded.preset`,
                    sortOrder: sql`excluded.sortOrder`,
                    // This phone's clock can be behind the server's, which stamped the empty one.
                    updatedAt: sql`max(excluded.updatedAt, ${categories.updatedAt} + 1)`,
                },
                setWhere: isEmptied,
                target: categories.id,
            })
    );
});

/** Whether the ledger was made for someone who signed in here before, and what it holds exists nowhere else. */
export const waitsForAnother = Effect.fn("ErasedProfiles.waitsForAnother")(function* waitsForAnother(
    registry: Database,
    ledger: Database
) {
    const maker = yield* awaitedMaker(ledger);
    const here = (yield* Meta.get(registry, "ledgerAdoption")) ?? (yield* getSyncAccountSubject(registry));
    return maker !== null && here !== null && maker !== here;
});

/** Whether the ledger of a deleted profile can go. One an erase took stays while it holds something from after it. */
export const canGo = Effect.fn("ErasedProfiles.canGo")(
    function* canGo(registry: Database, id: string) {
        const [row] = yield* query(() =>
            registry.select({ name: profiles.name }).from(profiles).where(eq(profiles.id, id))
        );
        const since = yield* emptiedAt(registry);
        if (row?.name !== "" || since === 0 || !profileLedgerFileExists(id)) {
            return true;
        }
        const ledger = yield* openProfileLedger(id);
        if (yield* waitsForAnother(registry, ledger)) {
            return false;
        }
        if (yield* isUsedSince(ledger, since)) {
            yield* reviveProfile(registry, id, yield* Meta.get(registry, "erasedSeen"));
            return false;
        }
        yield* notePhotosIn(registry, ledger);
        return true;
    },
    Effect.scoped,
    // Neither deleted nor given back while it can't be read: a later launch looks again.
    Effect.catchCause((cause) => Effect.logWarning("[outlayr] erased profile not read", cause).pipe(Effect.as(false)))
);
