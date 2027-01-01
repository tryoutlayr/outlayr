import { readdirSync, readFileSync } from "node:fs";

import { getIntlayer } from "intlayer";
import { describe, expect, it } from "vite-plus/test";

import { CATALOGS, DICTIONARY_KEYS, EN } from "./catalog";
import { SUPPORTED_LANGUAGES } from "./languages";

const PLACEHOLDER = /\{(\w+)\}/g;
const PLURAL_SUFFIX = /_(one|other)$/;
const BRAZILIAN_WORDS = /registr|compartilh|planej|você|revis(?:ar|e)\b|\bsalv(?:ar|e|o|a|ou)\b|lançamento/iu;

function placeholders(template: string): Set<string> {
    return new Set([...template.matchAll(PLACEHOLDER)].map((match) => match[1] as string));
}

describe("catalog parity", () => {
    // Types come from the content files, so a file missing from the list still compiles and shows raw keys on screen.
    it("loads every content file", () => {
        const folder = new URL("../content/", import.meta.url);
        const keys = readdirSync(folder)
            .filter((file) => file.endsWith(".content.ts"))
            .map((file) => readFileSync(new URL(file, folder), "utf-8").match(/^ {4}key: "([^"]+)"/mu)?.[1] ?? file);
        expect([...DICTIONARY_KEYS].sort()).toStrictEqual(keys.sort());
    });

    // The other tests compare the catalogs to each other, so an empty pair (a stale `.intlayer/`) passes them all.
    it("ships a populated catalog for every supported language, from every dictionary", () => {
        for (const language of SUPPORTED_LANGUAGES) {
            const catalog = CATALOGS[language];
            expect(Object.keys(catalog).length).toBeGreaterThan(500);
            for (const dictionary of DICTIONARY_KEYS) {
                expect(Object.keys(getIntlayer(dictionary, language)).length).toBeGreaterThan(0);
            }
        }
    });

    it("translates every English key into every other language", () => {
        for (const language of SUPPORTED_LANGUAGES) {
            const missing = Object.keys(EN).filter((key) => !(key in CATALOGS[language]));
            expect(missing).toStrictEqual([]);
        }
    });

    it("declares every key in exactly one dictionary", () => {
        const seen = new Map<string, string>();
        for (const name of DICTIONARY_KEYS) {
            for (const key of Object.keys(getIntlayer(name, "en"))) {
                const owner = seen.get(key);
                expect(owner).toBeUndefined();
                seen.set(key, name);
            }
        }
    });

    it("uses the same placeholders in every language", () => {
        for (const language of SUPPORTED_LANGUAGES) {
            for (const [key, english] of Object.entries(EN)) {
                const translated = CATALOGS[language][key];
                if (!translated) {
                    continue;
                }
                expect([...placeholders(translated)].sort()).toStrictEqual([...placeholders(english)].sort());
            }
        }
    });

    it("gives every platform twin a base key with the same placeholders", () => {
        for (const [key, twin] of Object.entries(EN)) {
            if (!/\.(android|tablet)$/.test(key)) {
                continue;
            }
            const base = EN[key.replace(/\.(android|tablet)$/, "") as keyof typeof EN];
            expect(base).toBeDefined();
            expect([...placeholders(twin)].sort()).toStrictEqual([...placeholders(base ?? "")].sort());
        }
    });

    it("pairs every plural key with its counterpart form", () => {
        for (const catalogName of SUPPORTED_LANGUAGES) {
            const catalog = CATALOGS[catalogName];
            for (const key of Object.keys(catalog)) {
                const match = key.match(PLURAL_SUFFIX);
                if (!match) {
                    continue;
                }
                const counterpart =
                    match[1] === "one" ? key.replace(PLURAL_SUFFIX, "_other") : key.replace(PLURAL_SUFFIX, "_one");
                expect(counterpart in catalog).toBeTruthy();
            }
        }
    });

    it("leaves no empty string in any catalog", () => {
        for (const catalogName of SUPPORTED_LANGUAGES) {
            for (const [, value] of Object.entries(CATALOGS[catalogName])) {
                expect(value.trim().length > 0).toBeTruthy();
            }
        }
    });

    // A pt-PT key left out falls back to the Brazilian text, so the parity checks above all pass.
    it("shows no Brazilian wording in European Portuguese", () => {
        const brazilian = Object.entries(CATALOGS["pt-PT"]).filter(([, value]) => BRAZILIAN_WORDS.test(value));
        expect(brazilian).toStrictEqual([]);
    });
});
