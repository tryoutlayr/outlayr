// Draws every file that shows the default app icon from the two sources in `assets/app-icon` and the colors below.

import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import sharp from "sharp";

/** Top and bottom of the tile, as hex. Two equal values make it flat. */
const BACKGROUND = {
    dark: ["#2a211d", "#17110f"],
    light: ["#dc4425", "#cf3c1f"],
} as const;

const SIZE = 1024;
/** The corner every preview of an icon is cut with. */
const CORNER = 229 / 1024;
/** How much of the canvas the art's circle may take where the system cuts the icon to a shape of its own. */
const SAFE = {
    /** 66dp of the adaptive icon's 108dp. */
    android: 66 / 108,
    /** The W3C's safe zone for a maskable icon is 80%, less a margin. */
    maskable: 0.76,
    /** Wear OS cuts a circle and adds no room of its own. */
    round: 0.84,
};
/** Below this a pixel is a soft shadow, which a mask may cut. */
const SOLID_ALPHA = 64;

const repo = resolve(import.meta.dirname, "../../..");
const native = join(repo, "apps/native");
const sources = join(native, "assets/app-icon");
const images = join(native, "assets/images");
const bundle = join(native, "assets/OutlayrPrimary.icon");
const webApp = join(repo, "apps/app/public");
const site = join(repo, "apps/site/public");

function gradient([top, bottom]: readonly [string, string], radius = 0): Buffer {
    return Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}"><linearGradient id="g" x2="0" y2="1"><stop stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient><rect width="${SIZE}" height="${SIZE}" rx="${radius * SIZE}" fill="url(#g)"/></svg>`
    );
}

/** Scales the art and centers it so a circle taking `share` of the canvas holds all of it. */
async function fitted(art: Buffer, share: number): Promise<Buffer> {
    const { data, info } = await sharp(art).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const solid: [x: number, y: number][] = [];
    for (let y = 0; y < info.height; y += 1) {
        for (let x = 0; x < info.width; x += 1) {
            if ((data[(y * info.width + x) * info.channels + 3] ?? 0) >= SOLID_ALPHA) {
                solid.push([x, y]);
            }
        }
    }
    const middle = (axis: 0 | 1) => {
        const [low, high] = solid.reduce(
            ([min, max], point) => [Math.min(min, point[axis]), Math.max(max, point[axis])],
            [Infinity, 0]
        );
        return (low + high + 1) / 2;
    };
    const center = [middle(0), middle(1)] as const;
    const reach = solid.reduce((most, [x, y]) => Math.max(most, Math.hypot(x - center[0], y - center[1])), 0) + 1;
    const scale = (SIZE * share) / 2 / reach;
    const href = `data:image/png;base64,${art.toString("base64")}`;
    return sharp(
        Buffer.from(
            `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}"><image width="${info.width}" height="${info.height}" transform="translate(${SIZE / 2} ${SIZE / 2}) scale(${scale}) translate(${-center[0]} ${-center[1]})" href="${href}"/></svg>`
        ),
        { unlimited: true }
    )
        .png()
        .toBuffer();
}

const on = (background: Buffer, art: Buffer) =>
    sharp(background)
        .composite([{ input: art }])
        .png()
        .toBuffer();

/** No alpha channel, which the stores and iOS's home screen icons ask for. */
const opaque = (tile: Buffer, size: number) => sharp(tile).resize(size, size).removeAlpha().png();
const transparent = (tile: Buffer, size: number) => sharp(tile).resize(size, size).png();

/** Icon Composer's color. */
function srgb(hex: string): string {
    const channels = [1, 3, 5].map((at) => (Number.parseInt(hex.slice(at, at + 2), 16) / 255).toFixed(5));
    return `srgb:${channels.join(",")},1.00000`;
}

const fill = ([top, bottom]: readonly [string, string]) =>
    top === bottom ? { solid: srgb(top) } : { "linear-gradient": [srgb(top), srgb(bottom)] };

const art = await sharp(join(sources, "foreground.png")).resize(SIZE, SIZE).png().toBuffer();
const monochrome = await sharp(join(sources, "monochrome.svg")).resize(SIZE, SIZE).png().toBuffer();

const ground = gradient(BACKGROUND.light);
const [square, rounded, maskable, round, adaptive, adaptiveMonochrome] = await Promise.all([
    on(ground, art),
    on(gradient(BACKGROUND.light, CORNER), art),
    fitted(art, SAFE.maskable).then((fit) => on(ground, fit)),
    fitted(art, SAFE.round).then((fit) => on(gradient(BACKGROUND.light, 0.5), fit)),
    fitted(art, SAFE.android),
    fitted(monochrome, SAFE.android),
]);

await Promise.all([join(bundle, "Assets"), join(images, "app-icon")].map((dir) => mkdir(dir, { recursive: true })));

await writeFile(join(bundle, "Assets/foreground.png"), art);
// Glass, specular and translucency are off because they wash out rendered art. See `docs/internals/app-icon.md`.
await writeFile(
    join(bundle, "icon.json"),
    `${JSON.stringify(
        {
            "fill-specializations": [
                { value: fill(BACKGROUND.light) },
                { appearance: "dark", value: fill(BACKGROUND.dark) },
            ],
            groups: [
                {
                    layers: [{ glass: false, "image-name": "foreground.png", name: "foreground" }],
                    shadow: { kind: "none", opacity: 0 },
                    specular: false,
                    translucency: { enabled: false, value: 0 },
                },
            ],
            "supported-platforms": { squares: "shared" },
        },
        null,
        2
    )}\n`
);

await Promise.all([
    opaque(square, SIZE).toFile(join(images, "app-icon/tile.png")),
    opaque(ground, SIZE).toFile(join(images, "app-icon/android-background.png")),
    transparent(adaptive, SIZE).toFile(join(images, "app-icon/android-foreground.png")),
    transparent(adaptiveMonochrome, SIZE).toFile(join(images, "app-icon/android-monochrome.png")),
    ...[1, 2, 3].map((scale) =>
        transparent(rounded, 56 * scale).toFile(
            join(images, `app-icon-previews/default${scale === 1 ? "" : `@${scale}x`}.png`)
        )
    ),
    sharp(round)
        .resize(192, 192)
        .webp({ quality: 90 })
        .toFile(join(native, "targets/wear/src/main/res/drawable-nodpi/launcher.webp")),
    opaque(square, 512).toFile(join(native, "store/play/icon.png")),
    opaque(square, SIZE).toFile(join(repo, "apps/clips/public/icon.png")),
    opaque(square, 180).toFile(join(webApp, "apple-touch-icon.png")),
    transparent(rounded, 192).toFile(join(webApp, "icon-192.png")),
    transparent(rounded, 512).toFile(join(webApp, "icon-512.png")),
    opaque(maskable, 512).toFile(join(webApp, "icon-maskable-512.png")),
    transparent(rounded, SIZE).toFile(join(site, "brand-kit/outlayr-app-icon.png")),
    ...[112, 224, 336].map((size) =>
        sharp(rounded)
            .resize(size, size)
            .webp({ quality: 90 })
            .toFile(join(site, `previews/app-icon-${size}.webp`))
    ),
]);

console.log(
    "Wrote the app icon. The press kit zip holds it too: run `sh scripts/brand-kit.sh` in apps/site, which needs `zip`."
);
