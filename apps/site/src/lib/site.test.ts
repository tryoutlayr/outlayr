import { readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vite-plus/test";

import { LEGAL_DAYS } from "./site";

const LOCALES = ["en", "de", "es", "fr", "pt"] as const;

function documents(locale: string): string[] {
    return readdirSync(join(import.meta.dirname, "../../content/legal", locale))
        .map((file) => file.replace(/\.mdx$/u, ""))
        .toSorted();
}

describe("legal effective dates", () => {
    it("publishes every date in every locale", () => {
        const slugs = Object.keys(LEGAL_DAYS).toSorted();

        for (const locale of LOCALES) {
            expect(documents(locale)).toEqual(slugs);
        }
    });
});
