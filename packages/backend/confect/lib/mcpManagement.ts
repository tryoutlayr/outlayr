import { fromWall, isoDay, wallMidnight, wallNoon } from "@outlayr/money/ledger-zone";
import type { OffsetAt } from "@outlayr/money/ledger-zone";
import type { RateLookup } from "@outlayr/money/rates";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { DatabaseReader, DatabaseWriter, MutationCtx } from "../_generated/services";
import mcpCreateRequestsTable from "../_generated/tables/mcpCreateRequests";
import photoObjectsTable from "../_generated/tables/photoObjects";
import photoSizesTable from "../_generated/tables/photoSizes";
import { CATEGORY_ICON_NAMES, isCategoryIconName } from "../categoryIcons";
import { keyedLocalId } from "../mcpEntries";
import { ManagementError } from "../mcpManagement";
import { isPro } from "../revenuecat";
import { dieAsConvexError } from "./convexError";
import { withoutErased } from "./erasedPhotos";
import { websiteLogoKey } from "./merchantLogo";
import { merchantLogoUrl, ownsPhotoKey } from "./photoKeys";
import { isReferenced } from "./profileLedger";
import { sha256Hex } from "./sha256Hex";
import { refuseWhileDeleting } from "./syncGuards";

export const requirePro = Effect.fn("McpManagement.requirePro")(function* requirePro(userId: string) {
    const ctx = yield* MutationCtx;
    if (!(yield* isPro(ctx, userId))) {
        return yield* managementError("Managing the synced ledger requires Outlayr Pro.");
    }
    yield* refuseWhileDeleting(userId);
});

export const managementError = (message: string) => new ManagementError({ message });
const HEX_COLOR = /^#[\da-f]{6}$/i;

export function validateArtwork({
    icon,
    color,
    emoji,
}: {
    icon?: string | null;
    color?: string | null;
    emoji?: string | null;
}) {
    if (icon != null && !isCategoryIconName(icon)) {
        return managementError(`Use one of these Outlayr icon names: ${CATEGORY_ICON_NAMES.join(", ")}.`);
    }
    if (color != null && !HEX_COLOR.test(color)) {
        return managementError("Use a six-digit hex color such as #AE703A.");
    }
    if (emoji != null && (emoji.length > 32 || !/[\p{Extended_Pictographic}\p{Regional_Indicator}⃣]/u.test(emoji))) {
        return managementError("Use an emoji.");
    }
    return null;
}

export const handleErrors = Effect.catchTags({
    AccountDeleting: dieAsConvexError,
    InvalidDate: dieAsConvexError,
    InvalidTimestamp: dieAsConvexError,
    ManagementError: dieAsConvexError,
});

export const requireConfirmedPhoto = Effect.fn("McpManagement.requireConfirmedPhoto")(function* requireConfirmedPhoto(
    userId: string,
    imageKey: string
) {
    if (!ownsPhotoKey(userId, imageKey)) {
        return yield* managementError("Use a photo uploaded to your Outlayr account.");
    }
    const reader = yield* DatabaseReader;
    const [photo, legacy] = yield* Effect.all([
        reader
            .table(photoSizesTable)
            .index("by_key", (q) => q.eq("key", imageKey))
            .first(),
        reader
            .table(photoObjectsTable)
            .index("by_key", (q) => q.eq("key", imageKey))
            .first(),
    ]);
    const isConfirmed =
        Option.exists(photo, (row) => row.bytes > 0 && row.goneBy === undefined) || Option.isSome(legacy);
    // An erased photo keeps its size until the store lets go of it.
    if (!isConfirmed || (yield* withoutErased(userId, [imageKey])).length === 0) {
        return yield* managementError("That photo is not in Outlayr. Upload it before using it.");
    }
});

export const verifiedImageKey = Effect.fn("McpManagement.verifiedImageKey")(function* verifiedImageKey(
    userId: string,
    key: string | undefined,
    website: string | undefined
) {
    if (key !== undefined) {
        // search_merchants also shows shared logo keys; one the ledger already uses is known to load.
        const usedLogo = merchantLogoUrl(key) !== null && (yield* isReferenced(userId, key));
        if (!usedLogo) {
            yield* requireConfirmedPhoto(userId, key);
        }
    }
    const imageKey = key ?? websiteLogoKey(website ?? "");
    if (imageKey === null) {
        return yield* managementError("Use the merchant's website domain, such as starbucks.com.");
    }
    return imageKey;
});

const CREATE_REQUEST_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const CREATE_REQUEST_PRUNE_BATCH = 4;
const encodeFingerprintInput = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

export const createId = Effect.fn("McpManagement.createId")(function* createId(
    userId: string,
    tool: string,
    key: string,
    input: readonly (string | number | boolean | null)[],
    matchesUntracked?: boolean
) {
    if (key.trim().length === 0 || key.length > 200) {
        return yield* managementError("Use an idempotency key of 1 to 200 characters.");
    }
    const id = yield* keyedLocalId(userId, `${tool}:${key}`);
    const encoded = yield* encodeFingerprintInput(input).pipe(Effect.orDie);
    const fingerprint = yield* sha256Hex(encoded);
    const reader = yield* DatabaseReader;
    const request = yield* reader
        .table(mcpCreateRequestsTable)
        .get("by_userId_and_localId", userId, id)
        .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));
    if (request ? request.fingerprint !== fingerprint : matchesUntracked === false) {
        return yield* managementError("This idempotency key is already used for a different request.");
    }
    // A legacy or expired request can be retried, but it cannot acquire a new fingerprint.
    if (request || matchesUntracked) {
        return id;
    }
    const writer = yield* DatabaseWriter;
    yield* writer.table(mcpCreateRequestsTable).insert({ fingerprint, localId: id, userId });
    // A retry after the cutoff still dedupes on the created row's localId, just without the fingerprint check.
    const cutoff = (yield* Clock.currentTimeMillis) - CREATE_REQUEST_TTL_MS;
    const oldest = yield* reader
        .table(mcpCreateRequestsTable)
        .index("by_userId", (q) => q.eq("userId", userId))
        .take(CREATE_REQUEST_PRUNE_BATCH);
    for (const row of oldest) {
        if (row._creationTime < cutoff) {
            yield* writer.table(mcpCreateRequestsTable).delete(row._id);
        }
    }
    return id;
});

export const writeRates = Effect.fn("McpManagement.writeRates")(function* writeRates() {
    const ctx = yield* MutationCtx;
    const lookup: RateLookup = (quote, rateType, day) =>
        Effect.promise(() =>
            ctx.db
                .query("exchangeRates")
                .withIndex("by_quote_and_rateType_and_date", (q) =>
                    q.eq("quote", quote).eq("rateType", rateType).lte("date", day)
                )
                .order("desc")
                .first()
        );
    return lookup;
});

export function localDayInstant(date: string, offsetAt: OffsetAt) {
    const midnight = wallMidnight(date);
    // A clock change at midnight (America/Santiago) skips local 00:00, so fromWall lands on the day before.
    return [fromWall(midnight, offsetAt), midnight - offsetAt(midnight), fromWall(wallNoon(date), offsetAt)].find(
        (candidate) => isoDay(candidate, offsetAt(candidate)) === date
    );
}
