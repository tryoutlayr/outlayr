import { expect, it } from "vite-plus/test";

import { affectedCmsPaths } from "./cms-paths";

it("localizes both the entry and its public hub", () => {
    expect(affectedCmsPaths("posts", "aguinaldo", "es")).toEqual(["/es/blog/aguinaldo", "/es/blog"]);
    expect(affectedCmsPaths("guides", "50-30-20-rule", "en")).toEqual(["/guides/50-30-20-rule", "/guides"]);
});

it("keeps the locale homepage out of legal page updates", () => {
    expect(affectedCmsPaths("legal", "privacy", "fr")).toEqual(["/fr/privacy"]);
});

it("skips entries without public pages", () => {
    expect(affectedCmsPaths("snippets", "intro", "en")).toEqual([]);
    expect(affectedCmsPaths("countries", "unsupported", "es")).toEqual([]);
    expect(affectedCmsPaths("countries", "venezuela", "es")).toEqual(["/es/countries/venezuela", "/es/countries"]);
});
