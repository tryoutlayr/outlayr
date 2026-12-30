import { SchemaToValidator } from "@confect/core";
import { tool } from "@convex-dev/mcp";
import type { ToolCtx } from "@convex-dev/mcp";
import { HOUR, MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { ConvexError } from "convex/values";
import * as Clock from "effect/Clock";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Base64 from "effect/encoding/Base64";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";

import { components, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { randomSecret } from "./accountDeletion";
import { readPhotoImage } from "./lib/photoImage";
import { runEdge } from "./lib/runEdge";
import { sha256Hex, sha256HexOfBytes } from "./lib/sha256Hex";
import { storageSetup } from "./lib/storageSetup";
import { readCappedBytes } from "./webhooks";

// The apps shrink a picked photo to a 512 px JPEG. An assistant's arrives as it is and syncs to every device, so it is
// held well under what a receipt may weigh.
export const MAX_ARTWORK_BYTES = 5 * 1024 * 1024;
/** A small file can still unpack into more pixels than a phone can hold. */
export const MAX_ARTWORK_SIDE = 4096;
export const LINK_TTL_MS = 15 * MINUTE;
export const MAX_OPEN_LINKS = 20;
// Longer than a day, because a photo sent twice in one day keeps its first timer.
export const UNUSED_PHOTO_TTL = Duration.hours(48);

export const LINK_GONE = "This upload link does not work any more. Ask for a new one.";
export const PHOTO_LINK_PREFIX = "/mcp/photos/";

export const photoUploads = new RateLimiter(components.rateLimiter, {
    mcpPhotoUploads: { capacity: 100, kind: "token bucket", period: HOUR, rate: 100 },
});

export class PhotoRefused extends Schema.TaggedError<PhotoRefused>()("PhotoRefused", {
    message: Schema.String,
    status: Schema.Number,
}) {}

const tooLarge = () =>
    new PhotoRefused({ message: "The photo is over 5 MB. Make it smaller, about 512 px a side.", status: 413 });

type PhotoCtx = Pick<ToolCtx, "runAction" | "runMutation" | "runQuery">;

const storePhoto = Effect.fn("McpPhotos.store")(function* storePhoto(
    ctx: PhotoCtx,
    owner: { linkId?: Id<"mcpPhotoLinks">; userId: string },
    bytes: Uint8Array
) {
    if (bytes.length > MAX_ARTWORK_BYTES) {
        return yield* tooLarge();
    }
    const image = readPhotoImage(bytes);
    if (image === null) {
        return yield* new PhotoRefused({
            message: "That is not a complete JPEG or PNG photo. Convert it, or send the whole file again.",
            status: 415,
        });
    }
    const [short, long] = [Math.min(image.width, image.height), Math.max(image.width, image.height)];
    if (short < 1 || long > MAX_ARTWORK_SIDE) {
        return yield* new PhotoRefused({
            message: `The photo is over ${MAX_ARTWORK_SIDE} px on a side. Make it smaller, about 512 px.`,
            status: 413,
        });
    }
    const provider = yield* storageSetup;
    // A half-set bucket must not silently start storing photos somewhere else.
    if (provider.kind === "unconfigured") {
        return yield* Effect.die(new ConvexError({ code: "STORAGE_UNCONFIGURED" }));
    }
    const digest = yield* sha256HexOfBytes(image.bytes);
    const reserved = yield* Effect.promise(() =>
        ctx.runMutation(internal.mcpPhotos.reserve, {
            ...owner,
            bytes: image.bytes.length,
            digest,
            extension: image.extension,
        })
    );
    if (reserved.kind === "refused") {
        return yield* new PhotoRefused(reserved);
    }
    const { key } = reserved;
    if (reserved.kind === "reserved") {
        yield* Effect.promise(() =>
            ctx.runAction(components.storage.objects.put, {
                bytes: image.bytes.buffer,
                contentType: image.type,
                key,
                provider,
            })
        );
        yield* Effect.promise(() =>
            ctx.runMutation(internal.photos.recordPhotoSize, { bytes: image.bytes.length, key })
        );
    }
    return { imageKey: key };
});

const DATA_URL = /^data:[^,]*;base64,/;

const uploadPhoto = Effect.fn("McpPhotos.upload")(function* uploadPhoto(ctx: PhotoCtx, userId: string, data: string) {
    const encoded = data.trim().replace(DATA_URL, "");
    // Four characters carry three bytes, so this refuses before decoding what could never fit.
    if (encoded.length > MAX_ARTWORK_BYTES * 1.5) {
        return yield* tooLarge();
    }
    const bytes = Base64.decode(encoded);
    if (Result.isFailure(bytes)) {
        return yield* new PhotoRefused({ message: "`data` must be the photo file in base64.", status: 400 });
    }
    return yield* storePhoto(ctx, { userId }, bytes.success);
});

/** The other end of an upload link, which is the credential: a photo goes to the account that asked for the link. */
export const receivePhoto = Effect.fn("McpPhotos.receive")(
    function* receivePhoto(ctx: PhotoCtx, request: Request) {
        const hash = yield* sha256Hex(new URL(request.url).pathname.slice(PHOTO_LINK_PREFIX.length));
        const now = yield* Clock.currentTimeMillis;
        const link = yield* Effect.promise(() => ctx.runQuery(internal.mcpPhotos.openLink, { hash, now }));
        if (link === null) {
            return yield* new PhotoRefused({ message: LINK_GONE, status: 410 });
        }
        const bytes = yield* Effect.promise(() => readCappedBytes(request, MAX_ARTWORK_BYTES));
        if (bytes === null) {
            return yield* tooLarge();
        }
        return Response.json(yield* storePhoto(ctx, link, bytes));
    },
    Effect.catchTags({
        PhotoRefused: ({ message, status }) => Effect.succeed(Response.json({ error: message }, { status })),
    })
);

const UploadPhotoInput = { data: Schema.String };
const UploadedPhoto = Schema.Struct({ imageKey: Schema.String });
const PhotoUploadLink = Schema.Struct({ expiresAt: Schema.String, uploadUrl: Schema.String });

const PHOTO_RULES =
    "JPEG or PNG, up to 5 MB and 4096 px a side; a square of about 512 px is best, as it shows as a small tile. The photo goes to the user's own Outlayr photo storage, without its location, camera details or other metadata. Pass the `imageKey` to update_merchant_artwork, set_merchant_rule, create_account or update_account; a photo nothing uses is removed after two days. Sending the same photo again is safe.";

export const photoTools = (scope: string, server: () => string) => ({
    upload_photo: tool({
        annotations: { destructiveHint: false, idempotentHint: true, openWorldHint: false },
        args: SchemaToValidator.compileSchema(Schema.Struct(UploadPhotoInput)).fields,
        description: `Uploads a small photo passed as text and returns its \`imageKey\`. \`data\` is the file in base64. If you can send an HTTP request, use create_photo_upload_link instead: it takes the file itself. Only send a photo the user gave you or asked for. ${PHOTO_RULES}`,
        handler: (ctx, { data }, user) =>
            runEdge(
                uploadPhoto(ctx, user.userId, data).pipe(
                    Effect.catchTags({ PhotoRefused: ({ message }) => Effect.die(new ConvexError(message)) })
                )
            ),
        returns: SchemaToValidator.compileSchema(UploadedPhoto),
        scope,
    }),
    create_photo_upload_link: tool({
        annotations: { destructiveHint: false, openWorldHint: false },
        description: `Returns a private \`uploadUrl\` for one photo, open until \`expiresAt\`. Send the file with an HTTP PUT, such as \`curl -T photo.jpg "<uploadUrl>"\`. The answer is JSON with the photo's \`imageKey\`, or an \`error\`. Do not share the link. Only send a photo the user gave you or asked for. ${PHOTO_RULES}`,
        handler: async (ctx, _args, user) => {
            const token = randomSecret();
            const hash = await runEdge(sha256Hex(token));
            const { expiresAt } = await ctx.runMutation(internal.mcpPhotos.createLink, { hash, user });
            return {
                expiresAt: new Date(expiresAt).toISOString(),
                uploadUrl: `${server()}${PHOTO_LINK_PREFIX}${token}`,
            };
        },
        returns: SchemaToValidator.compileSchema(PhotoUploadLink),
        scope,
    }),
});
