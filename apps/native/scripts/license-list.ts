import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

export type License = (typeof import("../src/screens/settings/licenses.json"))[number];

const PACKAGE_ROOT = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//;
const LICENSE_FILE = /^(licen[cs]e|copying)/i;
const LINE_EDGES = /^[ \t]+|[ \t]+$/gm;
const HARD_WRAP = /(?<=\S)\n(?=(?!\d+\.\s|[-*•]\s|\([a-z0-9]+\)\s)\S)/g;

interface Entry {
    licenses: Set<string>;
    pod: boolean;
    texts: Set<string>;
    versions: Set<string>;
}

const reflow = (text: string) =>
    text
        .replaceAll("\r\n", "\n")
        .replaceAll(LINE_EDGES, "")
        .replaceAll(HARD_WRAP, " ")
        .replaceAll(/\n{3,}/g, "\n\n")
        .trim();

/** The installed packages a source map's files come from. */
export const packageRoots = (sources: string[]) => [
    ...new Set(sources.map((source) => PACKAGE_ROOT.exec(source)?.[1]).filter((root) => root != null)),
];

export function readPackage(dir: string): License {
    const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf-8")) as {
        license?: string | { type: string };
        name: string;
        version: string;
    };
    const license = (typeof pkg.license === "string" ? pkg.license : pkg.license?.type) ?? "UNKNOWN";
    const file = readdirSync(dir).find((name) => LICENSE_FILE.test(name));
    const text = file ? readFileSync(join(dir, file), "utf-8") : license;
    return { license, name: pkg.name, pod: false, text, version: pkg.version };
}

/** The list as `licenses.json` holds it. A package in two versions is one entry with both. */
export function licensesJson(licenses: License[]): string {
    const entries = new Map<string, Entry>();
    for (const { name, version, license, text, pod } of licenses) {
        const entry = entries.get(name) ?? { licenses: new Set(), pod, texts: new Set(), versions: new Set() };
        entry.versions.add(version);
        entry.licenses.add(license);
        entry.texts.add(reflow(text));
        entries.set(name, entry);
    }
    const list: License[] = [...entries]
        .map(([name, entry]) => ({
            license: [...entry.licenses].join(", "),
            name,
            pod: entry.pod,
            text: [...entry.texts].join("\n\n"),
            version: [...entry.versions].join(", "),
        }))
        .toSorted((a, b) => a.name.localeCompare(b.name, "en"));
    return `${JSON.stringify(list, null, 4)}\n`;
}

export function writeOrCheck(file: string, json: string, check: boolean | undefined, howTo: string): void {
    const count = (JSON.parse(json) as License[]).length;
    if (!check) {
        writeFileSync(file, json);
        console.log(`Wrote ${count} licenses to ${basename(file)}.`);
        return;
    }
    if (readFileSync(file, "utf-8") !== json) {
        console.error(`${basename(file)} is stale. ${howTo}`);
        process.exit(1);
    }
    console.log(`${basename(file)} is current, ${count} entries.`);
}
