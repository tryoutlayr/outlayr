import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vite-plus/test";

import { FIXTURE_SOURCES, fixtureSourceOf, summarizeReading, summaryText } from "./fixture-summary";

// Anonymized real exports from scripts/triage.ts; each .parse.txt is the reading the last fix settled on.
const FIXTURES = join(import.meta.dirname, "fixtures");
const exports = readdirSync(FIXTURES).filter((file) => !file.endsWith(".parse.txt"));

describe("anonymized real exports", () => {
    it.each(exports)("%s reads as its .parse.txt records", (file) => {
        const source = fixtureSourceOf(file);
        if (source === undefined) {
            throw new Error(`${file} must start with a source: ${Object.keys(FIXTURE_SOURCES).join(", ")}`);
        }
        const reading = FIXTURE_SOURCES[source].read(readFileSync(join(FIXTURES, file)));
        expect(summaryText(summarizeReading(reading))).toBe(
            readFileSync(join(FIXTURES, file.replace(/\.[^.]+$/u, ".parse.txt")), "utf-8")
        );
    });
});
