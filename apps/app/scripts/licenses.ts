import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { mergeLicenses, packageRoots, readPackage, writeOrCheck } from "../../native/scripts/license-list";
import type { License } from "../../native/scripts/license-list";
import nativeLicenses from "../../native/src/screens/settings/licenses.json" with { type: "json" };

// Lists what the web app ships and the iPhone app does not. Reads the client's source maps:
// `vp build --sourcemap hidden` first.
const appRoot = resolve(import.meta.dirname, "..");
const outFile = join(appRoot, "src/components/dashboard/settings/about/web-licenses.json");
const assets = join(appRoot, ".output/public/assets");
/** They reach the page through CSS alone, so no source map names them. */
const IN_CSS = ["tailwindcss", "@fontsource-variable/fraunces"];
/** Built into a package's own file, so the source maps stop at that file. They install beside it. */
const PREBUILT = new Map([["posthog-js", ["@posthog/browser-common", "@posthog/core", "@posthog/types", "fflate"]]]);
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

/** es-toolkit credits Lodash in a NOTICE, and unpdf has the notices of pdf.js and its decoders in `dist/licenses`. */
const withNotices = (dir: string): License => {
    const own = readPackage(dir);
    const bundled = join(dir, "dist/licenses");
    const files = [
        ...readdirSync(dir).filter((name) => /^notice/i.test(name)),
        ...(existsSync(bundled) ? readdirSync(bundled).map((name) => join("dist/licenses", name)) : []),
    ].toSorted();
    return { ...own, text: [own.text, ...files.map((name) => readFileSync(join(dir, name), "utf-8"))].join("\n\n") };
};

const packages = roots
    .flatMap((root) => {
        const name = root.split("/node_modules/").at(-1) ?? "";
        const siblings = root.slice(0, -name.length);
        return [root, ...(PREBUILT.get(name) ?? []).map((inside) => join(siblings, inside))];
    })
    .toSorted()
    .map(withNotices)
    .filter(({ name }) => !name.startsWith(PAID));
// The screen shows the iPhone app's entry where both ship the same version.
const native = new Map(nativeLicenses.map((license) => [license.name, license]));
const webOnly = mergeLicenses(packages).filter(({ name, text, version }) => {
    const shared = native.get(name);
    return shared?.version !== version || shared.text !== text;
});

writeOrCheck(outFile, webOnly, args.check, "In apps/app, run `vp build --sourcemap hidden`, then `vp run licenses`.");
