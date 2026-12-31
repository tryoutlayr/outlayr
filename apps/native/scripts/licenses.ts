import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { nativeRoot, readIosBundle, readIosExport } from "./export-ios-bundle";
import { mergeLicenses, packageRoots, readPackage, writeOrCheck } from "./license-list";
import type { License } from "./license-list";

const outFile = join(nativeRoot, "src", "screens", "settings", "licenses.json");
const repoRoot = resolve(nativeRoot, "..", "..");
const podfileLock = join(nativeRoot, "ios", "Podfile.lock");
const acknowledgements = join(
    nativeRoot,
    "ios",
    "Pods",
    "Target Support Files",
    "Pods-Outlayr",
    "Pods-Outlayr-acknowledgements.plist"
);

const { values: args } = parseArgs({
    options: { check: { type: "boolean" }, "export-dir": { type: "string" } },
});

const licenses: License[] = [];

function addPackages(map: string): void {
    const parsed = JSON.parse(map) as { sections?: { map: { sources: string[] } }[]; sources?: string[] };
    const sources = parsed.sources ?? parsed.sections?.flatMap((section) => section.map.sources);
    if (!sources) {
        throw new Error("The bundle's source map lists no sources.");
    }
    // Sorted so a package bundled in two versions lists them the same way whatever order the map has.
    licenses.push(
        ...packageRoots(sources)
            .toSorted()
            .map((root) => readPackage(join(repoRoot, root)))
    );
}

function downloadedPods(lock: string): Map<string, string> {
    const [pods = "", rest = ""] = lock.split("\nDEPENDENCIES:");
    const versions = new Map(
        [...pods.matchAll(/^ {2}- ([^/\s]+)\S* \(([^)]+)\)/gm)].flatMap(([, name, version]) =>
            name === undefined || version === undefined ? [] : [[name, version] as const]
        )
    );
    const specRepos = rest.split("SPEC REPOS:")[1]?.split("\n\n")[0] ?? "";
    const names = [
        ...[...specRepos.matchAll(/^ {4}- (\S+)$/gm)].flatMap(([, name]) => (name === undefined ? [] : [name])),
        ...[...rest.matchAll(/^ {2}(\S+):\n(?: {4}.+\n)*? {4}:tag:/gm)].flatMap(([, name]) =>
            name === undefined ? [] : [name]
        ),
    ];
    return new Map(names.map((name) => [name, versions.get(name) ?? ""]));
}

function addPods(): void {
    if (!existsSync(podfileLock) || !existsSync(acknowledgements)) {
        console.warn("No ios/ build, so the pods already in licenses.json are kept.");
        const previous = JSON.parse(readFileSync(outFile, "utf-8")) as License[];
        licenses.push(...previous.filter((license) => license.pod));
        return;
    }
    const plist = execFileSync("plutil", ["-convert", "json", "-o", "-", acknowledgements], { encoding: "utf-8" });
    const specifiers = (
        JSON.parse(plist) as { PreferenceSpecifiers: { FooterText?: string; License?: string; Title: string }[] }
    ).PreferenceSpecifiers;
    for (const [name, version] of downloadedPods(readFileSync(podfileLock, "utf-8"))) {
        const acknowledgement = specifiers.find((specifier) => specifier.Title === name);
        if (!acknowledgement?.FooterText) {
            throw new Error(`CocoaPods wrote no acknowledgement for ${name}`);
        }
        licenses.push({
            license: acknowledgement.License ?? "UNKNOWN",
            name,
            pod: true,
            text: acknowledgement.FooterText,
            version,
        });
    }
}

const exportDir = args["export-dir"];
if (exportDir === undefined) {
    readIosBundle((_bundle, map) => addPackages(map));
} else {
    addPackages(readIosExport(resolve(exportDir)).map);
}
addPods();

writeOrCheck(
    outFile,
    mergeLicenses(licenses),
    args.check,
    "Run `node --import tsx scripts/licenses.ts` in apps/native."
);
