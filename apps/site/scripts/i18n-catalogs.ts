// `generate` writes the English catalogs GT translates from src/content; `check` fails when they drift from src/content
// or gt-lock.json, when a translation's shape, placeholders or related links differ from English, or when it breaks the
// punctuation rules in docs/internals/i18n-glossary.md. Needs no GT credentials.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";

import { ENGLISH } from "../src/content";

const SITE = path.join(import.meta.dirname, "..");
const ROOT = path.join(SITE, "src/i18n");
// Page copy fills {{name}}, app-ui and og fill {name}, and the voice demo reads {field|text}. Matched loosely and
// compared byte for byte, since the og card only replaces the exact "{price}".
const PLACEHOLDER = /\{\{?\s*\w+\s*\}?\}|\{\w+\|/gu;
// Limits like FREE_CAPTURES come from code, so a translation must follow English when they change.
const NUMBER = /^\d+$/u;
// Related links resolve against English slugs and throw on an unknown one, so a translated path breaks the build.
const RELATED = /\.related\.\d+$/u;
const PUNCTUATION = [
    ["—", "an em dash"],
    [" – ", "a spaced en dash"],
    ["!", "an exclamation mark"],
    ["¡", "an exclamation mark"],
    ["...", "three dots instead of …"],
] as const;
const { locales } = JSON.parse(readFileSync(path.join(SITE, "gt.config.json"), "utf-8")) as {
    locales: readonly string[];
};
const lock = JSON.parse(readFileSync(path.join(SITE, "gt-lock.json"), "utf-8")) as {
    entries: readonly { fileId: string; versionId: string; translations: Readonly<Record<string, object>> }[];
};

type Json = string | number | boolean | null | readonly Json[] | { readonly [key: string]: Json };

const fileOf = (locale: string, name: string) => path.join(ROOT, locale, `${name}.json`);
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const english: readonly (readonly [string, Json])[] = Object.entries(ENGLISH);

function readCatalog(file: string): Json | undefined {
    try {
        return JSON.parse(readFileSync(file, "utf-8")) as Json;
    } catch {
        return undefined;
    }
}

// Copy joined into sentences, like site.colon, needs its edge spaces; translators tend to trim them.
const dropsEdgeSpace = (source: string, translated: string) =>
    (/^\s/u.test(source) && !/^\s/u.test(translated)) || (/\s$/u.test(source) && !/\s$/u.test(translated));

const placeholders = (text: string) =>
    [...text.matchAll(PLACEHOLDER)]
        .map(([match]) => match)
        .toSorted()
        .join(",");

function compareText(value: Json, translated: Json, at: string): string[] {
    if (typeof value !== "string" || typeof translated !== "string") {
        return value === translated
            ? []
            : [`${at}: ${JSON.stringify(translated)} should stay ${JSON.stringify(value)}`];
    }
    if (translated.trim() === "" && value.trim() !== "") {
        return [`${at}: empty`];
    }
    if ((NUMBER.test(value) || RELATED.test(at)) && value !== translated) {
        return [`${at}: ${JSON.stringify(translated)} should stay ${JSON.stringify(value)}`];
    }
    if (dropsEdgeSpace(value, translated)) {
        return [`${at}: drops a leading or trailing space English has`];
    }
    if (placeholders(value) !== placeholders(translated)) {
        return [`${at}: placeholders ${placeholders(translated) || "none"} should be ${placeholders(value)}`];
    }
    return PUNCTUATION.filter(([mark]) => translated.includes(mark) && !value.includes(mark)).map(
        ([, name]) => `${at}: has ${name}`
    );
}

// Array.isArray narrows a readonly array to any[].
const isList = (node: Json): node is readonly Json[] => Array.isArray(node);

// Pages call .map() on lists and read keys off objects, so a list turned into an object crashes the page.
function compare(source: Json, translation: Json, at: string): string[] {
    if (isList(source)) {
        if (!isList(translation) || translation.length !== source.length) {
            return [`${at}: should be a list of ${source.length}, like English`];
        }
        return source.flatMap((item, index) => compare(item, translation[index] ?? null, `${at}.${index}`));
    }
    if (source instanceof Object) {
        if (!(translation instanceof Object) || isList(translation)) {
            return [`${at}: should be an object, like English`];
        }
        return [
            ...Object.keys(translation)
                .filter((key) => !Object.hasOwn(source, key))
                .map((key) => `${at}.${key}: not in English`),
            ...Object.entries(source).flatMap(([key, child]) => {
                const translated = translation[key];
                return translated === undefined
                    ? [`${at}.${key}: missing`]
                    : compare(child, translated, `${at}.${key}`);
            }),
        ];
    }
    return translation instanceof Object ? [`${at}: shape differs from English`] : compareText(source, translation, at);
}

function generate() {
    mkdirSync(path.join(ROOT, "en"), { recursive: true });
    for (const [name, copy] of english) {
        writeFileSync(fileOf("en", name), JSON.stringify(copy, null, 2));
    }
    console.log(`Wrote ${english.length} English catalogs to src/i18n/en.`);
}

// GT keys its lock by the English file's path and hashes its text. A new English version resets the entry's
// translations, so a locale missing from it kept stale copy from a partial run.
function problemsInLock(name: string): string[] {
    const file = `src/i18n/en/${name}.json`;
    const entry = lock.entries.find(({ fileId }) => fileId === sha256(file));
    if (entry?.versionId !== sha256(readFileSync(path.join(SITE, file), "utf-8"))) {
        return [`en/${name}.json: changed since the last gt translate`];
    }
    return locales
        .filter((locale) => !(entry.translations[locale] instanceof Object))
        .map((locale) => `${locale}/${name}.json: not translated from the current English`);
}

function check() {
    const names = new Set(english.map(([name]) => name));
    const problems = english
        .filter(([name, copy]) => !isDeepStrictEqual(readCatalog(fileOf("en", name)), copy))
        .map(([name]) => `en/${name}.json: out of date with src/content`);
    if (problems.length === 0) {
        problems.push(...english.flatMap(([name]) => problemsInLock(name)));
    }
    const known = new Set(["en", ...locales]);
    // The runtime reads any language folder, so one gt.config.json doesn't list would ship unchecked.
    for (const locale of readdirSync(ROOT).filter((entry) => !known.has(entry))) {
        problems.push(`${locale}: not a locale in gt.config.json`);
    }
    for (const locale of known) {
        const files = existsSync(path.join(ROOT, locale)) ? readdirSync(path.join(ROOT, locale)) : [];
        problems.push(
            ...files
                .filter((file) => file.endsWith(".json") && !names.has(path.basename(file, ".json")))
                .map((file) => `${locale}/${file}: no English source`)
        );
    }
    for (const locale of locales) {
        for (const [name, copy] of english) {
            const translation = readCatalog(fileOf(locale, name));
            problems.push(
                ...(translation === undefined
                    ? [`${locale}/${name}.json: missing`]
                    : compare(copy, translation, name).map((problem) => `${locale}/${problem}`))
            );
        }
    }
    if (problems.length > 0) {
        console.error(problems.join("\n"));
        console.error(
            "\nRun `vp run i18n:translate` in apps/site, which regenerates English and translates what changed."
        );
        process.exitCode = 1;
    } else {
        console.log(`${english.length} catalogs match English and gt-lock.json in ${locales.join(", ")}.`);
    }
}

const [command] = process.argv.slice(2);
if (command === "generate") {
    generate();
} else if (command === "check") {
    check();
} else {
    console.error("Usage: vpx scripts/i18n-catalogs.ts generate|check");
    process.exitCode = 1;
}
