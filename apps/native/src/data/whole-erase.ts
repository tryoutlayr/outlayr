import { ERASED_SETTINGS } from "@outlayr/money/erase";
import { isNotNull, isNull } from "drizzle-orm";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import type { Database } from "@/db/client";
import { profiles } from "@/db/schema";
import { transaction } from "@/db/transaction";
import type { Language } from "@/i18n/languages";

import { Meta } from "./app-meta-core";
import { seedCategories } from "./categories-core";
import { forgetTraces, noteResidue } from "./erased-traces";
import { photoFileName } from "./photo-store-core";
import { tombstoneProfile } from "./profiles-core";
import { withForeignKeysOff } from "./sync-engine-core";
import { SYNCED_SPECS, SYNCED_TABLES } from "./sync-tables";
import { invalidateAll } from "./table-invalidation";

class WholeEraseError extends Schema.TaggedError<WholeEraseError>()("WholeEraseError", { cause: Schema.Defect() }) {
    override get message(): string {
        return "Erasing everything failed";
    }
}

const failed = (cause: unknown) => new WholeEraseError({ cause });
const query = <A>(run: () => PromiseLike<A>) => Effect.tryPromise({ catch: failed, try: run });

const isUri = Schema.is(Schema.String);

const ERASED_TABLES = SYNCED_TABLES.filter((table) => table !== "appMeta" && table !== "profiles");

/**
 * Leaves Personal as the first launch does. Rows are dropped, not tombstoned: the server leaves the tombstones for the
 * other devices, and a row still waiting to go out leaves the queue with it. `along` is written with it or not at all.
 */
export const wipePersonal = Effect.fn("WholeErase.wipe")(function* wipePersonal<E, R>(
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
                for (const table of ERASED_TABLES) {
                    const { photos, table: rows } = SYNCED_SPECS[table];
                    if (photos !== null) {
                        const held = yield* query(() =>
                            db.select({ uri: photos.imageUri }).from(photos.table).where(isNotNull(photos.imageUri))
                        );
                        yield* noteResidue(
                            db,
                            held.flatMap(({ uri }) => (isUri(uri) ? [photoFileName(uri)] : []))
                        );
                    }
                    yield* query(() => db.delete(rows));
                }
                yield* forgetTraces(db, yield* Clock.currentTimeMillis);
                yield* Meta.remove(db, [
                    ...ERASED_SETTINGS,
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

/** Their ledgers go when the registry next opens or syncs. `kept` are the ones the server left, for being shared. */
export const tombstoneProfiles = Effect.fn("WholeErase.tombstoneProfiles")(function* tombstoneProfiles(
    registry: Database,
    askedAt: number,
    kept: readonly string[]
) {
    const live = yield* query(() =>
        registry
            .select({ dateCreated: profiles.dateCreated, id: profiles.id })
            .from(profiles)
            .where(isNull(profiles.deletedAt))
    );
    for (const { dateCreated, id } of live) {
        if (!kept.includes(id) && (dateCreated?.getTime() ?? 0) <= askedAt) {
            yield* tombstoneProfile(registry, id);
        }
    }
});
