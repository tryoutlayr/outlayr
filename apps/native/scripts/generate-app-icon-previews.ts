// A `.icon` bundle has no runtime form JS can draw, so the App Icon picker shows these committed PNGs instead.
// `generate-app-icon.ts` draws the default icon's.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { rasterize, requireRsvgConvert } from "./hugeicon-raster";

/** The largest the app draws one: the top of the App icon page. */
const TILE_SIZE = 56;
/** The corner the drawn sources are cut with, for the illustrations, which come square. */
const CORNER = 229;

const scriptDir = dirname(new URL(import.meta.url).pathname);
const sourceDir = resolve(scriptDir, "../assets/app-icon-previews");
const illustrationDir = resolve(scriptDir, "../assets/app-icons");
const outputDir = resolve(scriptDir, "../assets/images/app-icon-previews");

requireRsvgConvert();

const slugOf = (name: string) =>
    name
        .replace(/^Outlayr/, "")
        .replaceAll(/(?<=.)(?=[A-Z])/g, "-")
        .toLowerCase();

function cutPicture(path: string): string {
    const pixels = readFileSync(path).toString("base64");
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 1024 1024"><clipPath id="tile"><rect width="1024" height="1024" rx="${CORNER}"/></clipPath><image width="1024" height="1024" clip-path="url(#tile)" xlink:href="data:image/png;base64,${pixels}"/></svg>`;
}

const previews = [
    ...readdirSync(sourceDir)
        .filter((file) => file.endsWith(".svg"))
        .map((file) => ({ slug: file.replace(/\.svg$/, ""), svg: readFileSync(join(sourceDir, file), "utf-8") })),
    ...readdirSync(illustrationDir)
        .filter((file) => file.endsWith(".png"))
        .map((file) => ({ slug: slugOf(file.replace(/\.png$/, "")), svg: cutPicture(join(illustrationDir, file)) })),
    { slug: "testing", svg: cutPicture(resolve(scriptDir, "../assets/images/icon-testing.png")) },
];

for (const { slug, svg } of previews) {
    rasterize(svg, join(outputDir, slug), TILE_SIZE);
}

console.log(`Wrote ${previews.length} app icon previews to ${outputDir}`);
