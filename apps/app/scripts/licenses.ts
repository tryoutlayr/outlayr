import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { licensesJson, packageRoots, readPackage, writeOrCheck } from "../../native/scripts/license-list";
import type { License } from "../../native/scripts/license-list";
import nativeLicenses from "../../native/src/screens/settings/licenses.json" with { type: "json" };

// Lists what the web app ships and the iPhone app does not. Reads the client's source maps:
// `vp build --sourcemap hidden` first.
const appRoot = resolve(import.meta.dirname, "..");
const outFile = join(appRoot, "src/components/dashboard/settings/about/web-licenses.json");
const assets = join(appRoot, ".output/public/assets");
/** They reach the page through CSS alone, so no source map names them. */
const IN_CSS = ["tailwindcss", "@fontsource-variable/fraunces"];
/** Paid icons come with a contract instead of a notice, and a checkout without the token has none. */
const PAID = "@hugeicons-pro/";

const { values: args } = parseArgs({ options: { check: { type: "boolean" } } });

const maps = existsSync(assets) ? readdirSync(assets).filter((name) => name.endsWith(".js.map")) : [];
if (maps.length === 0) {
    throw new Error("No source maps in .output/public/assets. Run `vp build --sourcemap hidden` first.");
}
const sources = maps.flatMap((name) => {
    const map = JSON.parse(readFileSync(join(assets, name), "utf-8")) as { sources: string[] };
    return map.sources.map((source) => resolve(assets, source));
});
const roots = [...packageRoots(sources), ...IN_CSS.map((name) => join(appRoot, "node_modules", name))];

/** unpdf carries pdf.js and its decoders, with their notices in `dist/licenses`. */
const withBundled = (dir: string): License => {
    const own = readPackage(dir);
    const bundled = join(dir, "dist/licenses");
    if (!existsSync(bundled)) {
        return own;
    }
    const texts = readdirSync(bundled)
        .toSorted()
        .map((name) => readFileSync(join(bundled, name), "utf-8"));
    return { ...own, text: [own.text, ...texts].join("\n\n") };
};

const native = new Set(nativeLicenses.map((license) => license.name));
const licenses = roots
    .toSorted()
    .map(withBundled)
    .filter(({ name }) => !native.has(name) && !name.startsWith(PAID));

writeOrCheck(
    outFile,
    licensesJson(licenses),
    args.check,
    "In apps/app, run `vp build --sourcemap hidden`, then `vp run licenses`."
);
