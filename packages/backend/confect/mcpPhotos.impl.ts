import { isoDay } from "@outlayr/money/ledger-zone";
import * as Clock from "effect/Clock";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import { components } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import type { QueryCtx as QueryContext } from "../convex/_generated/server";
import type { Docs } from "./_generated/docs";
import { FunctionImpl, GroupImpl } from "./_generated/server";
import { DatabaseReader, DatabaseWriter, MutationCtx, QueryCtx, Scheduler } from "./_generated/services";
import mcpPhotoLinksTable from "./_generated/tables/mcpPhotoLinks";
import dataErasureSpec from "./dataErasure.spec";
import { syncStateOf } from "./lib/ledgerErasure";
import { handleErrors, managementError, requirePro } from "./lib/mcpManagement";
import { photoKeyFor } from "./lib/photoKeys";
import { refsTo } from "./lib/refsTo";
import { sha256Hex } from "./lib/sha256Hex";
import { LINK_GONE, LINK_TTL_MS, MAX_OPEN_LINKS, PhotoRefused, photoUploads, UNUSED_PHOTO_TTL } from "./mcpPhotos";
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

const isLive = Effect.fn("McpPhotos.isLive")(function* isLive(
    ctx: Pick<QueryContext, "runQuery">,
    link: Docs["mcpPhotoLinks"],
    now: number
) {
    if (link.expiresAt <= now) {
        return false;
    }
    const grants = yield* Effect.promise(() => ctx.runQuery(components.mcp.grants.list, { userId: link.userId }));
    return grants.some((grant) => grant._id === link.connectionId);
});

const openLink = FunctionImpl.make(
    spec,
    "openLink",
    Effect.fn("McpPhotos.openLink")(function* openLink({ hash, now }) {
        const link = yield* (yield* DatabaseReader)
            .table(mcpPhotoLinksTable)
            .index("by_hash", (q) => q.eq("hash", hash))
            .first();
        return Option.isSome(link) && (yield* isLive(yield* QueryCtx, link.value, now))
            ? { linkId: link.value._id, userId: link.value.userId }
            : null;
    }, Effect.orDie)
);

// Asked again here because a slow body can outlast the link or the connection it was opened under.
const linkFor = Effect.fn("McpPhotos.linkFor")(function* linkFor(linkId: Id<"mcpPhotoLinks">, now: number) {
    const ctx = yield* MutationCtx;
    const link = yield* Effect.promise(() => ctx.db.get(linkId));
    if (link === null || !(yield* isLive(ctx, link, now))) {
        return yield* new PhotoRefused({ message: LINK_GONE, status: 410 });
    }
    return link;
});

// The key comes from the bytes, so a retry lands on the photo it already sent. The day and the last erase are part of
// it, so a photo sent again after its key was let go of never shares a key with a delete still under way.
const photoKeyOf = Effect.fn("McpPhotos.photoKeyOf")(function* photoKeyOf(photo: {
    at: number;
    digest: string;
    extension: string;
    userId: string;
}) {
    const erasedAt = (yield* syncStateOf(photo.userId))?.erasedAt ?? 0;
    const name = yield* sha256Hex(`${photo.digest}:${isoDay(photo.at, 0)}:${erasedAt}`);
    return photoKeyFor(photo.userId, `mcp-${name}.${photo.extension}`);
});

const reserve = FunctionImpl.make(
    spec,
    "reserve",
    Effect.fn("McpPhotos.reserve")(
        function* reserve({ bytes, digest, extension, linkId, userId }) {
            const ctx = yield* MutationCtx;
            yield* requirePro(userId);
            const now = yield* Clock.currentTimeMillis;
            const link = linkId === undefined ? null : yield* linkFor(linkId, now);
            // A link keeps the day it was made, so a retry past midnight is still the same photo.
            const key = yield* photoKeyOf({ at: link?._creationTime ?? now, digest, extension, userId });
            if (link?.imageKey !== undefined && link.imageKey !== key) {
                return yield* new PhotoRefused({
                    message: "This upload link was already used. Ask for a new one.",
                    status: 410,
                });
            }
            // Only a photo that gets in spends the link, so a refused one can be fixed and sent again.
            const spend = link === null ? Effect.void : Effect.promise(() => ctx.db.patch(link._id, { imageKey: key }));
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
