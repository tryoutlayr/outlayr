import { isErasedSetting } from "@outlayr/money/erase";
import { eq } from "drizzle-orm";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import type { Database } from "@/db/client";
import { profiles } from "@/db/schema";
import { transaction } from "@/db/transaction";
import type { Language } from "@/i18n/languages";

import { Meta } from "./app-meta-core";
import { SYNCED_META_NAMES } from "./app-meta-registry";
import { seedCategories } from "./categories-core";
import { forgetTraces, noteErasedPhotos, notePhotosIn } from "./erased-traces";
import { tombstoneProfile } from "./profiles-core";
import { withForeignKeysOff } from "./sync-engine-core";
import { LEDGER_TABLES, SYNCED_SPECS, SYNCED_TABLES } from "./sync-tables";
import { invalidateAll } from "./table-invalidation";

class WholeEraseError extends Schema.TaggedError<WholeEraseError>()("WholeEraseError", { cause: Schema.Defect() }) {
    override get message(): string {
        return "Erasing everything failed";
    }
}

const failed = (cause: unknown) => new WholeEraseError({ cause });
const query = <A>(run: () => PromiseLike<A>) => Effect.tryPromise({ catch: failed, try: run });

/**
 * Leaves a ledger as the first launch does. Rows are dropped, not tombstoned, and a row still waiting to go out leaves
 * the queue with it. `along` is written with it or not at all.
 */
export const emptyLedger = Effect.fn("WholeErase.emptyLedger")(function* emptyLedger<E, R>(
    db: Database,
    language: Language,
    along: Effect.Effect<void, E, R>
) {
    yield* withForeignKeysOff(
        db,
        transaction(
            db,
            Effect.gen(function* wipe() {
                yield* along;
                // Also the ones of profiles that stay: a file a row still names is not removed.
                yield* notePhotosIn(db, db);
                for (const table of LEDGER_TABLES) {
                    yield* query(() => db.delete(SYNCED_SPECS[table].table));
                }
                const now = yield* Clock.currentTimeMillis;
                yield* forgetTraces(db, now);
                yield* Meta.remove(db, [
                    ...SYNCED_META_NAMES.filter(isErasedSetting),
                    "broughtAt",
                    "syncCursor",
                    "syncHeldByLimit",
                    "syncReread",
                    "syncRestoresReread",
                ]);
                yield* seedCategories(db, language);
            }),
            failed
        )
    );
    yield* Effect.sync(() => invalidateAll(SYNCED_TABLES));
});

/** The server leaves the tombstones for the other devices. The stamp is what empties this phone's profiles as well. */
export const wipePersonal = <E, R>(db: Database, language: Language, along: Effect.Effect<void, E, R>) =>
    emptyLedger(
        db,
        language,
        Effect.gen(function* stamp() {
            yield* along;
            yield* Meta.set(db, "wipedAt", yield* Clock.currentTimeMillis);
        })
    );

export const NO_LOOK = {
    customColor: null,
    emoji: null,
    icon: null,
    imageColor: null,
    imageKey: null,
    imageUri: null,
    name: "",
};

/**
 * Their ledgers go when the registry next opens or syncs. `kept` are the ones the server left, for being shared. One
 * deleted earlier still has its name and its photo, which go too.
 */
export const tombstoneProfiles = Effect.fn("WholeErase.tombstoneProfiles")(function* tombstoneProfiles(
    registry: Database,
    askedAt: number,
    kept: readonly string[]
) {
    const all = yield* query(() => registry.select().from(profiles));
    for (const { dateCreated, deletedAt, id, imageUri } of all) {
        if (!kept.includes(id) && dateCreated.getTime() <= askedAt) {
            if (deletedAt === null) {
                yield* tombstoneProfile(registry, id);
            }
            yield* noteErasedPhotos(registry, [imageUri]);
            yield* query(() => registry.update(profiles).set(NO_LOOK).where(eq(profiles.id, id)));
        }
    }
});
