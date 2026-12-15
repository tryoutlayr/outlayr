// Turns a failing export into an anonymized fixture and prints how it parses (docs/operations/importer-triage.md).
// New export:  vpx packages/importer/scripts/triage.ts <export> [--source rial|tu-caja] [--name <slug>] [--force]
// After a fix: vpx packages/importer/scripts/triage.ts <fixture> [--accept]
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";

import { strFromU8, unzipSync } from "fflate";

import {
    FIXTURE_SOURCES,
    fixtureSourceOf,
    isFixtureSource,
    summarizeReading,
    summaryText,
} from "../src/sources/fixture-summary";
import type { FixtureSource, SummaryLine } from "../src/sources/fixture-summary";
import { anonymizeCsv, anonymizeXlsx, survivingWords } from "./anonymize";
import type { Anonymized } from "./anonymize";

const FIXTURES = resolve(import.meta.dirname, "../src/sources/fixtures");
const ANONYMIZERS: Record<FixtureSource, (bytes: Uint8Array) => Anonymized> = {
    rial: anonymizeCsv,
    "tu-caja": anonymizeXlsx,
};
const PREVIEW_LINES = 40;

const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
        accept: { type: "boolean" },
        force: { type: "boolean" },
        name: { type: "string" },
        source: { type: "string" },
    },
});
const [input] = positionals;
if (input === undefined || !existsSync(input)) {
    console.error("Usage: triage.ts <export or fixture> [--source rial|tu-caja] [--name <slug>] [--force] [--accept]");
    process.exit(1);
}
const path = resolve(input);
const bytes = new Uint8Array(readFileSync(path));

const sourceOf = (file: string): FixtureSource | null => {
    const named = values.source ?? fixtureSourceOf(basename(file));
    if (named !== undefined && isFixtureSource(named)) {
        return named;
    }
    const sources = Object.keys(FIXTURE_SOURCES).filter(isFixtureSource);
    const reads = sources.find((source) => {
        const reading = FIXTURE_SOURCES[source].read(bytes);
        return reading.ok || reading.error !== "notExport";
    });
    return reads ?? sources.find((source) => `.${FIXTURE_SOURCES[source].extension}` === extname(file)) ?? null;
};
const source = sourceOf(path);
if (source === null) {
    console.error(`No reader takes ${basename(path)}. Pass --source ${Object.keys(FIXTURE_SOURCES).join("|")}.`);
    process.exit(1);
}
const { read } = FIXTURE_SOURCES[source];

const head = (text: string) => {
    const lines = text.trimEnd().split("\n");
    const more = lines.length > PREVIEW_LINES ? `\n... ${lines.length - PREVIEW_LINES} more lines` : "";
    return `${lines.slice(0, PREVIEW_LINES).join("\n")}${more}`;
};

if (dirname(path) === FIXTURES) {
    const recordedPath = path.replace(/\.[^.]+$/u, ".parse.txt");
    const now = summaryText(summarizeReading(read(bytes)));
    if (values.accept === true) {
        writeFileSync(recordedPath, now);
        console.log(`Recorded ${relative(process.cwd(), recordedPath)}.`);
        process.exit(0);
    }
    const scratchDir = mkdtempSync(join(tmpdir(), "triage-"));
    const scratch = join(scratchDir, basename(recordedPath));
    writeFileSync(scratch, now);
    const labels = ["--src-prefix=recorded/", "--dst-prefix=now/", "--no-index", "--no-color"];
    try {
        execFileSync("git", ["diff", ...labels, "--", recordedPath, scratch], { stdio: "pipe" });
        console.log(`${basename(path)} parses as recorded:\n\n${head(now)}`);
    } catch (error) {
        const output = error instanceof Error && "stdout" in error ? String(error.stdout) : "";
        const diff = output
            .replaceAll(recordedPath.replace(/^\//u, ""), basename(recordedPath))
            .replaceAll(scratch.replace(/^\//u, ""), basename(scratch));
        console.log(`Before (recorded) and after (this checkout) for ${basename(path)}:\n\n${diff}`);
        console.log("Run again with --accept to record the new output.");
    } finally {
        rmSync(scratchDir, { force: true, recursive: true });
    }
    process.exit(0);
}

const anonymized = ANONYMIZERS[source](bytes);
if (!anonymized.ok) {
    console.error(`Cannot anonymize ${basename(path)}: ${anonymized.reason}. Nothing was written.`);
    process.exit(1);
}
const comparable = (lines: readonly SummaryLine[]) => lines.filter((line) => line.comparable).map((line) => line.text);
const before = comparable(summarizeReading(read(bytes)));
const fixture = summarizeReading(read(anonymized.bytes));
const after = comparable(fixture);
const lineCount = Math.max(before.length, after.length);
const drift = Array.from({ length: lineCount }, (_, index) => before[index] !== after[index]).filter(Boolean).length;

const fixtureText =
    source === "tu-caja"
        ? Object.values(unzipSync(anonymized.bytes))
              .map((part) => strFromU8(part))
              .join("\n")
        : strFromU8(anonymized.bytes);
const surviving = survivingWords(anonymized.replaced, fixtureText);
if (surviving.length > 0) {
    // Printing them would put the private text in the transcript.
    console.error(`${surviving.length} replaced words still appear in the fixture. Nothing was written.`);
    process.exit(1);
}
if (drift > 0 && values.force !== true) {
    console.error(
        `Shape check: ${drift} of ${lineCount} lines of days, kinds, currencies and links read differently from the original, so the fixture may not reproduce the bug. Nothing was written; --force writes it anyway.`
    );
    process.exit(1);
}

const name = values.name ?? new Date().toISOString().slice(0, 10);
const target = join(FIXTURES, `${source}-${name}.${FIXTURE_SOURCES[source].extension}`);
if (existsSync(target)) {
    console.error(`${relative(process.cwd(), target)} exists. Pass another --name.`);
    process.exit(1);
}
mkdirSync(FIXTURES, { recursive: true });
writeFileSync(target, anonymized.bytes);
writeFileSync(target.replace(/\.[^.]+$/u, ".parse.txt"), summaryText(fixture));

console.log(`Wrote ${relative(process.cwd(), target)} and its .parse.txt (${source}).`);
console.log(
    drift === 0
        ? `Shape check: the fixture parses like the original, ${lineCount} lines of days, kinds, currencies, notes and links.`
        : `Shape check: ${drift} of ${lineCount} lines differ from the original (written with --force).`
);
console.log(
    `Categories, types, days and rates are kept as written; read them below before committing.\n\n${head(summaryText(fixture))}`
);
