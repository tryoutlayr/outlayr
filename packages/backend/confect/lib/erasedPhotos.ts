import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import type { Docs } from "../_generated/docs";
import { DatabaseReader } from "../_generated/services";
import dataErasuresTable from "../_generated/tables/dataErasures";
import merchantRulesTable from "../_generated/tables/merchantRules";
import photoSizesTable from "../_generated/tables/photoSizes";
import profileMembersTable from "../_generated/tables/profileMembers";
import profilesTable from "../_generated/tables/profiles";
import syncStateTable from "../_generated/tables/syncState";
import { syncOwner } from "../sync";
import { erasureOf, isOwed, syncStateOf } from "./ledgerErasure";
import { SYNCED_TABLE_HANDLES } from "./syncTableHandles";
import { IMAGE_KEY_TABLES } from "./syncTables";
import { readUnion } from "./tableUnion";

/** Of the 4,096 index ranges a transaction may read. The rest is for whatever else it does. */
const LOOKUPS = 3000;

/** Copies of one entry can share its photo. */
const NAMED_BY = 20;

export const ownProfileIds = Effect.fn("ErasedPhotos.ownProfileIds")(function* ownProfileIds(userId: string) {
    const reader = yield* DatabaseReader;
    const [registered, synced] = yield* Effect.all([
        reader
            .table(profilesTable)
            .index("by_user_and_seq", (q) => q.eq("userId", userId))
            .collect(),
        // A profile's rows can arrive before its registry row does.
        reader
            .table(syncStateTable)
            .index("by_user", (q) => q.gt("userId", `${userId}:`).lt("userId", `${userId};`))
            .collect(),
    ]);
    return [
        ...new Set([
            ...registered.map((row) => row.localId),
            ...synced.map((state) => state.userId.slice(userId.length + 1)),
        ]),
    ];
});

/** Every ledger that may still name one of the person's photos, a shared profile they left included. */
export const ledgersWithPhotos = Effect.fn("ErasedPhotos.ledgersWithPhotos")(function* ledgersWithPhotos(
    userId: string
) {
    const memberships = yield* (yield* DatabaseReader)
        .table(profileMembersTable)
        .index("by_memberId_and_leftAt", (q) => q.eq("memberId", userId))
        .collect();
    return [
        userId,
        ...(yield* ownProfileIds(userId)).map((profileId) => syncOwner(userId, profileId)),
        ...memberships.map((row) => syncOwner(row.ownerId, row.profileId)),
    ];
});

/** How many photos one transaction can look for in that many ledgers. */
export const photosPerPage = (ledgers: readonly string[]) =>
    Math.max(1, Math.floor(LOOKUPS / (ledgers.length * (IMAGE_KEY_TABLES.length + 2))));

/** Whether something that stays names the photo. What the erase has not reached yet does not count. */
export const isStillNamed = Effect.fn("ErasedPhotos.isStillNamed")(function* isStillNamed(
    key: string,
    ledgers: readonly string[]
) {
    for (const ledgerKey of ledgers) {
        const state = yield* syncStateOf(ledgerKey);
        const erasure = state === null ? null : erasureOf(state);
        for (const table of IMAGE_KEY_TABLES) {
            const rows = yield* (yield* readUnion(SYNCED_TABLE_HANDLES[table]))
                .index("by_user_and_imageKey", (q) => q.eq("userId", ledgerKey).eq("imageKey", key))
                .take(NAMED_BY);
            if (rows.some((row) => erasure === null || !isOwed(erasure, row))) {
                return true;
            }
        }
        const rules = yield* (yield* DatabaseReader)
            .table(merchantRulesTable)
            .index("by_user_and_imageKey", (q) => q.eq("userId", ledgerKey).eq("imageKey", key))
            .take(NAMED_BY);
        if (rules.some((rule) => rule._creationTime >= (erasure?.at ?? 0))) {
            return true;
        }
    }
    return false;
});

const isGoing = (photo: Docs["photoSizes"] | null, erasedAt: number, isUnderWay: boolean) =>
    photo === null ? isUnderWay : photo.goneBy !== undefined || (isUnderWay && photo._creationTime < erasedAt);

/**
 * The person's own photos without those an erase covers, which a bucket may go on holding for a while. A page too big
 * to look through answers fewer, as it does for a stale key.
 */
export const withoutErased = Effect.fn("ErasedPhotos.withoutErased")(function* withoutErased(
    userId: string,
    keys: readonly string[]
) {
    const erasedAt = (yield* syncStateOf(userId))?.erasedAt;
    if (erasedAt === undefined || keys.length === 0) {
        return keys;
    }
    const reader = yield* DatabaseReader;
    const job = yield* reader
        .table(dataErasuresTable)
        .index("by_userId", (q) => q.eq("userId", userId))
        .first();
    const isUnderWay = Option.exists(job, ({ stage }) => stage !== "services");
    const ledgers = yield* ledgersWithPhotos(userId);
    let looks = photosPerPage(ledgers);
    const readable: string[] = [];
    for (const key of keys) {
        const photo = yield* reader
            .table(photoSizesTable)
            .index("by_key", (q) => q.eq("key", key))
            .first();
        if (!isGoing(Option.getOrNull(photo), erasedAt, isUnderWay)) {
            readable.push(key);
            continue;
        }
        looks -= 1;
        if (looks >= 0 && (yield* isStillNamed(key, ledgers))) {
            readable.push(key);
        }
    }
    return readable;
});
