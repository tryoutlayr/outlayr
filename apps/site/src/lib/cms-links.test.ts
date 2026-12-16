import { expect, it } from "vite-plus/test";

import { cmsLinks } from "./cms-links";

const links = cmsLinks([
    { group: "c1", kind: "countries", locale: "en", slug: "venezuela" },
    { group: "c1", kind: "countries", locale: "es", slug: "venezuela" },
    { group: "p1", kind: "posts", locale: "en", slug: "one-budget-for-two-or-six" },
    { group: "p2", kind: "posts", locale: "en", slug: "student-budget-app" },
    { group: "p2", kind: "posts", locale: "de", slug: "budget-app-fuer-studenten" },
    { group: "p3", kind: "posts", locale: "es", slug: "aguinaldo" },
    { group: "l1", kind: "legal", locale: "fr", slug: "privacy" },
]);

it("sends a hub link where the hub fallback would redirect", () => {
    expect(links.href("/pt/countries")).toBe("/es/countries");
    expect(links.href("/pt/blog")).toBe("/blog");
    expect(links.href("/de/blog")).toBe("/de/blog");
});

it("links an untranslated entry in the language it is published in", () => {
    expect(links.href("/de/blog/one-budget-for-two-or-six#plan")).toBe("/blog/one-budget-for-two-or-six#plan");
    expect(links.href("/blog/aguinaldo")).toBe("/es/blog/aguinaldo");
    expect(links.href("/pt/countries/venezuela")).toBe("/es/countries/venezuela");
});

it("follows a translation to its own slug", () => {
    expect(links.href("/de/blog/student-budget-app")).toBe("/de/blog/budget-app-fuer-studenten");
});

it("keeps links that already resolve, and leaves unknown and non-CMS paths alone", () => {
    expect(links.href("/fr/privacy")).toBe("/fr/privacy");
    expect(links.href("/de/blog/missing")).toBeUndefined();
    expect(links.href("/de/tools/dolar-bcv-hoy")).toBeUndefined();
    expect(links.href("https://tryoutlayr.com/de/blog")).toBeUndefined();
});
