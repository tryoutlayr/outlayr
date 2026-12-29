/// <reference types="vite/client" />

import mcpTest from "@convex-dev/mcp/test";
import rateLimiterTest from "@convex-dev/rate-limiter/test";
import { storageComponent } from "@outlayr/storage/test";
import revenuecatTest from "convex-revenuecat/test";
import { convexTest } from "convex-test";
import * as Crc32 from "effect/encoding/Crc32";
import { afterEach, beforeEach, describe, expect, it, test, vi } from "vite-plus/test";

import { api, components, internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import { photoKeyFor } from "./lib/photoKeys";
import { LINK_TTL_MS, MAX_ARTWORK_BYTES, MAX_ARTWORK_SIDE } from "./mcpPhotos";
import { PHOTO_QUOTA_BYTES } from "./photos";
import { authenticatedAs, modules, revokePro, seedProUser } from "./test.helpers";

beforeEach(() => {
    vi.stubEnv("CONVEX_SITE_URL", "https://example.convex.site");
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
});

function setup() {
    const t = convexTest(schema, modules);
    mcpTest.register(t);
    rateLimiterTest.register(t);
    revenuecatTest.register(t);
    t.registerComponent("storage", storageComponent.schema, storageComponent.modules);
    return t;
}

type Client = ReturnType<typeof setup>;
interface ToolResult {
    content: { text: string }[];
    isError?: boolean;
    structuredContent?: { expiresAt?: string; imageKey?: string; uploadUrl?: string };
}

async function connect(t: Client, userId: string, scopes?: string[]) {
    const { apiKey, id } = await t.action(internal.mcp.createApiKeyForUser, { scopes, userId });
    const call = async (name: string, args: Record<string, unknown> = {}) => {
        const response = await t.fetch("/mcp", {
            body: JSON.stringify({ id: 1, jsonrpc: "2.0", method: "tools/call", params: { arguments: args, name } }),
            headers: {
                accept: "application/json, text/event-stream",
                authorization: `Bearer ${apiKey}`,
                "content-type": "application/json",
                "mcp-protocol-version": "2025-06-18",
            },
            method: "POST",
        });
        // SAFETY: the tests below only call tools, which answer in this shape.
        const { result } = (await response.json()) as { result?: ToolResult };
        return { result, status: response.status };
    };
    return { call, grantId: id };
}

function chunk(name: string, data: Uint8Array) {
    const bytes = new Uint8Array(data.length + 12);
    const view = new DataView(bytes.buffer);
    view.setUint32(0, data.length);
    bytes.set(new TextEncoder().encode(name), 4);
    bytes.set(data, 8);
    view.setUint32(data.length + 8, Crc32.compute(bytes.subarray(4, data.length + 8)));
    return bytes;
}

function png({ padding = 0, seed = 1, side = 8 } = {}) {
    const header = new Uint8Array(13);
    const view = new DataView(header.buffer);
    view.setUint32(0, side);
    view.setUint32(4, side);
    header.set([8, 2, 0, 0, 0], 8);
    return new Uint8Array([
        0x89,
        0x50,
        0x4e,
        0x47,
        0x0d,
        0x0a,
        0x1a,
        0x0a,
        ...chunk("IHDR", header),
        ...chunk("IDAT", new Uint8Array(padding + 4).fill(seed)),
        ...chunk("IEND", new Uint8Array()),
    ]);
}

const JPEG = Uint8Array.from(
    Buffer.from("ffd8ffe000040000ffc0000b080010002001011100ffda0008010100003f00010203ffd9", "hex")
);

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

const sizes = (t: Client) => t.run((ctx) => ctx.db.query("photoSizes").collect());

async function link(connection: Awaited<ReturnType<typeof connect>>) {
    const { result } = await connection.call("create_photo_upload_link");
    return new URL(result?.structuredContent?.uploadUrl ?? "").pathname;
}

async function send(t: Client, path: string, bytes: Uint8Array) {
    const response = await t.fetch(path, { body: new Blob([Uint8Array.from(bytes)]), method: "PUT" });
    // SAFETY: the endpoint answers one of these two.
    return { body: (await response.json()) as { error?: string; imageKey?: string }, status: response.status };
}

describe("a photo sent as text", () => {
    it("is stored as the caller's own, once however often it is sent", async () => {
        const t = setup();
        const owner = await seedProUser(t);
        const { call } = await connect(t, owner.userId);

        const first = await call("upload_photo", { data: base64(png()) });
        const again = await call("upload_photo", { data: `data:image/svg+xml;base64,${base64(png())}` });

        const key = first.result?.structuredContent?.imageKey ?? "";
        expect(key).toMatch(new RegExp(`^transaction-photos/${owner.userId}/mcp-[0-9a-f]{64}\\.png$`));
        expect(again.result?.structuredContent?.imageKey).toBe(key);
        await expect(sizes(t)).resolves.toMatchObject([{ bytes: png().length, key, userId: owner.userId }]);
        await expect(
            t.action(components.storage.objects.read, { key, maxBytes: MAX_ARTWORK_BYTES })
        ).resolves.toMatchObject({ kind: "stored" });
    });

    it("cannot be used by another account", async () => {
        const t = setup();
        const owner = await seedProUser(t);
        const other = await seedProUser(t);
        const mine = await connect(t, owner.userId);
        const theirs = await connect(t, other.userId);
        const { result } = await mine.call("upload_photo", { data: base64(png()) });
        const imageKey = result?.structuredContent?.imageKey;

        const stolen = await theirs.call("update_merchant_artwork", { descriptor: "Cafe", imageKey });
        const same = await theirs.call("upload_photo", { data: base64(png()) });

        expect(stolen.result?.isError).toBeTruthy();
        expect(same.result?.structuredContent?.imageKey).toContain(other.userId);
    });

    it.each([
        ["an SVG", new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>')],
        ["a page behind a PNG signature", new Uint8Array([...png().subarray(0, 8), ...Buffer.from("<html>")])],
        ["a cut-off PNG", png().subarray(0, -6)],
        ["a PNG with a changed byte", png().map((byte, index) => (index === 45 ? 9 : byte))],
        ["a cut-off JPEG", JPEG.subarray(0, -2)],
        ["a picture too large to unpack", png({ side: MAX_ARTWORK_SIDE + 1 })],
        ["a file over the limit", png({ padding: MAX_ARTWORK_BYTES })],
    ])("refuses %s and keeps nothing", async (_name, bytes) => {
        const t = setup();
        const owner = await seedProUser(t);
        const { call } = await connect(t, owner.userId);

        const { result } = await call("upload_photo", { data: base64(bytes) });

        expect(result?.isError).toBeTruthy();
        await expect(sizes(t)).resolves.toHaveLength(0);
    });

    it("needs Pro, the edit permission and room in the photo quota", async () => {
        const t = setup();
        const owner = await seedProUser(t);
        const data = base64(png());
        const reader = await connect(t, owner.userId, ["ledger:read"]);
        const { call } = await connect(t, owner.userId);

        const denied = await reader.call("upload_photo", { data });
        const filler = await t.run((ctx) =>
            ctx.db.insert("photoSizes", {
                bytes: PHOTO_QUOTA_BYTES,
                key: photoKeyFor(owner.userId, "big.jpg"),
                userId: owner.userId,
            })
        );
        const full = await call("upload_photo", { data });
        await t.run((ctx) => ctx.db.delete(filler));
        await revokePro(t, owner);
        const free = await call("upload_photo", { data });

        expect(denied.status === 403 || denied.result?.isError).toBeTruthy();
        expect(full.result?.content[0]?.text).toContain("no room left");
        expect(free.result?.content[0]?.text).toContain("free plan");
        await expect(sizes(t)).resolves.toHaveLength(0);
    });
});

/** The first directory of an Exif block: the camera's name, how it was held, and the way to the location. */
function exif(orientation: number) {
    const tiff = new Uint8Array(80);
    const view = new DataView(tiff.buffer);
    tiff.set(new TextEncoder().encode("II"));
    view.setUint16(2, 42, true);
    view.setUint32(4, 8, true);
    view.setUint16(8, 3, true);
    for (const [index, [tag = 0, type = 0, count = 0, value = 0]] of [
        [0x01_0f, 2, 14, 50],
        [0x01_12, 3, 1, orientation],
        [0x88_25, 4, 1, 64],
    ].entries()) {
        const at = 10 + index * 12;
        view.setUint16(at, tag, true);
        view.setUint16(at + 2, type, true);
        view.setUint32(at + 4, count, true);
        view.setUint32(at + 8, value, true);
    }
    tiff.set(new TextEncoder().encode("SECRET 48.85N"), 50);
    return tiff;
}

const bytesOf = (...parts: (string | readonly number[] | Uint8Array)[]) =>
    Uint8Array.from(Buffer.concat(parts.map((part) => Buffer.from(part as string))));

const segment = (marker: number, ...parts: Parameters<typeof bytesOf>) => {
    const payload = bytesOf(...parts);
    return bytesOf([0xff, marker, 0, payload.length + 2], payload);
};

/** What the store holds for a photo, after checking that both ways in give the same key. */
async function stored(photo: Uint8Array) {
    const t = setup();
    const owner = await seedProUser(t);
    const connection = await connect(t, owner.userId);
    const { result } = await connection.call("upload_photo", { data: base64(photo) });
    const key = result?.structuredContent?.imageKey ?? "";
    await expect(send(t, await link(connection), photo)).resolves.toMatchObject({ body: { imageKey: key } });
    const read = await t.action(components.storage.objects.read, { key, maxBytes: MAX_ARTWORK_BYTES });
    const bytes = read.kind === "stored" ? new Uint8Array(read.bytes) : new Uint8Array();
    await expect(sizes(t)).resolves.toMatchObject([{ bytes: bytes.length, key }]);
    return bytes;
}

describe("a photo that says where it was taken", () => {
    const held = (orientation: number) =>
        bytesOf("MM", [0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0]);

    it("is stored as a JPEG with only its colors and how it was held", async () => {
        const icc = segment(0xe2, "ICC_PROFILE\0", [1, 1], "colors");
        const adobe = segment(0xee, "Adobe", [0, 100, 0, 0, 0, 0, 1]);
        const frame = [0xff, 0xc0, 0, 11, 8, 0, 16, 0, 32, 1, 1, 0x11, 0];
        const scan = [0xff, 0xda, 0, 8, 1, 1, 0, 0, 63, 0, 1, 0xff, 0, 0xff, 0xd0, 2];
        const table = segment(0xc4, [0, 1, 2]);
        const photo = bytesOf(
            [0xff, 0xd8],
            segment(0xe0, "JFIF\0", [1, 1, 0, 0, 1, 0, 1, 2, 1], "SECRET"),
            segment(0xe0, "JFXX\0", [0x10], "SECRET"),
            segment(0xe1, "Exif\0\0", exif(6)),
            segment(0xe1, "Exif\0\0", exif(1)),
            segment(0xe1, "http://ns.adobe.com/xap/1.0/\0SECRET"),
            segment(0xe2, "MPF\0SECRET"),
            icc,
            segment(0xed, "Photoshop 3.0\0SECRET"),
            adobe,
            segment(0xfe, "SECRET"),
            frame,
            scan,
            segment(0xfe, "SECRET between scans"),
            table,
            scan,
            [0xff, 0xd9],
            [0xff, 0xd8],
            segment(0xe1, "Exif\0\0", exif(1)),
            [0xff, 0xd9]
        );

        await expect(stored(photo)).resolves.toStrictEqual(
            bytesOf(
                [0xff, 0xd8],
                segment(0xe0, "JFIF\0", [1, 1, 0, 0, 1, 0, 1, 0, 0]),
                segment(0xe1, "Exif\0\0", held(6)),
                segment(0xe1, "Exif\0\0", held(1)),
                icc,
                adobe,
                frame,
                scan,
                table,
                scan,
                [0xff, 0xd9]
            )
        );
    });

    it("is stored as a PNG without its text, time or Exif", async () => {
        const plain = png();
        const colors = chunk("gAMA", new Uint8Array([0, 0, 0xb1, 0x8f]));
        const [head, rest] = [plain.subarray(0, 33), plain.subarray(33)];
        const hidden = ["tEXt", "zTXt", "iTXt", "tIME", "prVt"].map((name) => chunk(name, bytesOf("SECRET")));
        const photo = bytesOf(head, colors, ...hidden, chunk("eXIf", exif(8)), rest, "SECRET");

        await expect(stored(photo)).resolves.toStrictEqual(bytesOf(head, colors, chunk("eXIf", held(8)), rest));
    });
});

describe("an upload link", () => {
    it("takes one photo, and that photo again when its answer was lost", async () => {
        const t = setup();
        const owner = await seedProUser(t);
        const path = await link(await connect(t, owner.userId));

        const bad = await send(t, path, new TextEncoder().encode("<html>"));
        const first = await send(t, path, JPEG);
        const retry = await send(t, path, JPEG);
        const second = await send(t, path, png());

        expect(bad.status).toBe(415);
        expect(first).toMatchObject({ body: { imageKey: expect.stringContaining(owner.userId) }, status: 200 });
        expect(retry).toStrictEqual(first);
        expect(second.status).toBe(410);
        await expect(sizes(t)).resolves.toHaveLength(1);
    });

    it("stops working when it expires or its connection is removed", async () => {
        vi.useFakeTimers();
        const t = setup();
        const owner = await seedProUser(t);
        const connection = await connect(t, owner.userId);
        const late = await link(connection);
        vi.setSystemTime(Date.now() + LINK_TTL_MS + 1000);
        const expired = await send(t, late, png());
        const revoked = await link(connection);
        await authenticatedAs(t, owner).mutation(api.mcp.revokeConnection, { id: connection.grantId });
        const cut = await send(t, revoked, png());
        const guessed = await send(t, "/mcp/photos/guess", png());

        expect([expired.status, cut.status, guessed.status]).toStrictEqual([410, 410, 410]);
        await expect(sizes(t)).resolves.toHaveLength(0);
    });

    it("is refused when its connection goes while the photo is arriving", async () => {
        const t = setup();
        const owner = await seedProUser(t);
        const connection = await connect(t, owner.userId);
        await link(connection);
        const linkId = await t.run(async (ctx) => (await ctx.db.query("mcpPhotoLinks").first())?._id);
        await authenticatedAs(t, owner).mutation(api.mcp.revokeConnection, { id: connection.grantId });

        const late = await t.mutation(internal.mcpPhotos.reserve, {
            bytes: 1,
            digest: "d",
            extension: "png",
            linkId,
            userId: owner.userId,
        });

        expect(late).toMatchObject({ kind: "refused", status: 410 });
    });

    it("still answers a retry after midnight", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(Date.UTC(2026, 11, 29, 23, 55));
        const t = setup();
        const owner = await seedProUser(t);
        const path = await link(await connect(t, owner.userId));
        const first = await send(t, path, png());
        vi.setSystemTime(Date.UTC(2026, 11, 30, 0, 5));

        await expect(send(t, path, png())).resolves.toStrictEqual(first);
        expect(first.status).toBe(200);
    });

    it("refuses a body over the limit", async () => {
        const t = setup();
        const owner = await seedProUser(t);
        const path = await link(await connect(t, owner.userId));

        const { status } = await send(t, path, new Uint8Array(MAX_ARTWORK_BYTES + 1));

        expect(status).toBe(413);
    });
});

test("does not take an erased photo's key for a stored one while its new upload is on the way", async () => {
    const t = setup();
    const owner = await seedProUser(t);
    const { call } = await connect(t, owner.userId);
    const imageKey = photoKeyFor(owner.userId, "tile.jpg");
    await t.run((ctx) =>
        ctx.db.insert("photoSizes", { bytes: 1024, goneBy: Date.now(), key: imageKey, userId: owner.userId })
    );
    await authenticatedAs(t, owner).mutation(api.photos.requestUpload, { name: "tile.jpg" });

    const early = await call("update_merchant_artwork", { descriptor: "Cafe", imageKey });

    expect(early.result?.isError).toBeTruthy();
    await expect(sizes(t)).resolves.toMatchObject([{ bytes: 0, key: imageKey }]);
});

describe("a photo nothing uses", () => {
    it("is let go of after two days, while one an account shows stays", async () => {
        vi.useFakeTimers();
        const t = setup();
        const owner = await seedProUser(t);
        const { call } = await connect(t, owner.userId);
        const keyOf = async (seed: number) =>
            (await call("upload_photo", { data: base64(png({ seed })) })).result?.structuredContent?.imageKey ?? "";
        const used = await keyOf(1);
        const unused = await keyOf(2);
        const created = await call("create_account", {
            artwork: { imageKey: used },
            currency: "USD",
            idempotencyKey: "a",
            kind: "asset",
            name: "Wallet",
        });
        expect(created.result?.isError).toBeUndefined();

        await t.finishAllScheduledFunctions(vi.runAllTimers);

        const rows = await sizes(t);
        expect(rows.find((row) => row.key === used)?.goneBy).toBeUndefined();
        expect(rows.find((row) => row.key === unused)?.goneBy).toBeDefined();
        const read = (key: string) => t.action(components.storage.objects.read, { key, maxBytes: MAX_ARTWORK_BYTES });
        await expect(read(used)).resolves.toMatchObject({ kind: "stored" });
        await expect(read(unused)).resolves.toStrictEqual({ kind: "missing" });
        const applied = await call("update_merchant_artwork", { descriptor: "Cafe", imageKey: unused });
        expect(applied.result?.isError).toBeTruthy();
    });
});
