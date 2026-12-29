import { isoDay } from "@outlayr/money/ledger-zone";
import * as Clock from "effect/Clock";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import { components } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { FunctionImpl, GroupImpl } from "./_generated/server";
import { DatabaseReader, DatabaseWriter, MutationCtx, QueryCtx, Scheduler } from "./_generated/services";
import mcpPhotoLinksTable from "./_generated/tables/mcpPhotoLinks";
import dataErasureSpec from "./dataErasure.spec";
import { syncStateOf } from "./lib/ledgerErasure";
import { handleErrors, managementError, requirePro } from "./lib/mcpManagement";
import { photoKeyFor } from "./lib/photoKeys";
import { refsTo } from "./lib/refsTo";
import { sha256Hex } from "./lib/sha256Hex";
import { LINK_TTL_MS, MAX_OPEN_LINKS, PhotoRefused, photoUploads, UNUSED_PHOTO_TTL } from "./mcpPhotos";
import spec from "./mcpPhotos.spec";
import { PHOTO_QUOTA_BYTES, UPLOAD_WEIGH_DELAY_SECONDS } from "./photos";
import { checkPhotoQuota, photoSizeOf, reserveUploadKey } from "./photos.impl";
import photosSpec from "./photos.spec";

const refs = refsTo({ dataErasure: dataErasureSpec, photos: photosSpec });

const createLink = FunctionImpl.make(spec, "createLink", ({ hash, user }) =>
    Effect.gen(function* create() {
        yield* requirePro(user.userId);
        const writer = yield* DatabaseWriter;
        const now = yield* Clock.currentTimeMillis;
        const links = yield* (yield* DatabaseReader)
            .table(mcpPhotoLinksTable)
            .index("by_userId", (q) => q.eq("userId", user.userId))
            .collect();
        const expired = links.filter((link) => link.expiresAt <= now);
        for (const link of expired) {
            yield* writer.table(mcpPhotoLinksTable).delete(link._id);
        }
        if (links.length - expired.length >= MAX_OPEN_LINKS) {
            return yield* managementError("Too many upload links at once. Wait a few minutes and try again.");
        }
        const expiresAt = now + LINK_TTL_MS;
        yield* writer
            .table(mcpPhotoLinksTable)
            .insert({ connectionId: user.connectionId, expiresAt, hash, userId: user.userId });
        return { expiresAt };
    }).pipe(handleErrors, Effect.orDie)
);

const openLink = FunctionImpl.make(
    spec,
    "openLink",
    Effect.fn("McpPhotos.openLink")(function* openLink({ hash, now }) {
        const ctx = yield* QueryCtx;
        const link = yield* (yield* DatabaseReader)
            .table(mcpPhotoLinksTable)
            .index("by_hash", (q) => q.eq("hash", hash))
            .first();
        if (Option.isNone(link) || link.value.expiresAt <= now) {
            return null;
        }
        const { _id: linkId, connectionId, userId } = link.value;
        const grants = yield* Effect.promise(() => ctx.runQuery(components.mcp.grants.list, { userId }));
        return grants.some((grant) => grant._id === connectionId) ? { linkId, userId } : null;
    }, Effect.orDie)
);

/** A second photo is refused, the same one is not. */
const requireUnspent = Effect.fn("McpPhotos.requireUnspent")(function* requireUnspent(
    linkId: Id<"mcpPhotoLinks">,
    imageKey: string
) {
    const { db } = yield* MutationCtx;
    const link = yield* Effect.promise(() => db.get(linkId));
    if (link === null || (link.imageKey !== undefined && link.imageKey !== imageKey)) {
        return yield* new PhotoRefused({
            message: "This upload link was already used. Ask for a new one.",
            status: 410,
        });
    }
});

// The key comes from the bytes, so a retry lands on the photo it already sent. The day and the last erase are part of
// it, so a photo sent again after its key was let go of never shares a key with a delete still under way.
const photoKeyOf = Effect.fn("McpPhotos.photoKeyOf")(function* photoKeyOf(photo: {
    digest: string;
    extension: string;
    userId: string;
}) {
    const day = isoDay(yield* Clock.currentTimeMillis, 0);
    const erasedAt = (yield* syncStateOf(photo.userId))?.erasedAt ?? 0;
    const name = yield* sha256Hex(`${photo.digest}:${day}:${erasedAt}`);
    return photoKeyFor(photo.userId, `mcp-${name}.${photo.extension}`);
});

const reserve = FunctionImpl.make(
    spec,
    "reserve",
    Effect.fn("McpPhotos.reserve")(
        function* reserve({ bytes, digest, extension, linkId, userId }) {
            const ctx = yield* MutationCtx;
            yield* requirePro(userId);
            const key = yield* photoKeyOf({ digest, extension, userId });
            if (linkId !== undefined) {
                yield* requireUnspent(linkId, key);
            }
            // Only a photo that gets in spends the link, so a refused one can be fixed and sent again.
            const spend =
                linkId === undefined ? Effect.void : Effect.promise(() => ctx.db.patch(linkId, { imageKey: key }));
            const existing = yield* photoSizeOf(key);
            if (existing !== null && existing.bytes > 0 && existing.goneBy === undefined) {
                yield* spend;
                return { key, kind: "stored" as const };
            }
            yield* checkPhotoQuota(userId, PHOTO_QUOTA_BYTES, bytes);
            const { ok } = yield* Effect.promise(() => photoUploads.limit(ctx, "mcpPhotoUploads", { key: userId }));
            if (!ok) {
                return yield* new PhotoRefused({
                    message: "Too many photos in the last hour. Try again later.",
                    status: 429,
                });
            }
            yield* reserveUploadKey(userId, key);
            yield* spend;
            const scheduler = yield* Scheduler;
            // Settles the size if the upload dies between storing the bytes and recording them.
            yield* scheduler.runAfter(Duration.seconds(UPLOAD_WEIGH_DELAY_SECONDS), refs.internal.photos.weighUpload, {
                key,
            });
            yield* scheduler.runAfter(UNUSED_PHOTO_TTL, refs.internal.dataErasure.releasePhotos, {
                keys: [key],
                userId,
            });
            return { key, kind: "reserved" as const };
        },
        Effect.catchTags({
            AccountDeleting: ({ message }) => Effect.succeed({ kind: "refused" as const, message, status: 403 }),
            ManagementError: ({ message }) => Effect.succeed({ kind: "refused" as const, message, status: 403 }),
            PhotoQuotaExceeded: () =>
                Effect.succeed({
                    kind: "refused" as const,
                    message: "This Outlayr account has no room left for photos.",
                    status: 507,
                }),
            PhotoRefused: ({ message, status }) => Effect.succeed({ kind: "refused" as const, message, status }),
            PhotoUploadsUnconfirmed: () =>
                Effect.succeed({
                    kind: "refused" as const,
                    message: "Too many uploads at once. Wait a few minutes and try again.",
                    status: 429,
                }),
        }),
        Effect.orDie
    )
);

export default GroupImpl.make(spec).pipe(
    Layer.provide(createLink),
    Layer.provide(openLink),
    Layer.provide(reserve),
    GroupImpl.finalize
);
