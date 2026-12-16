import { expect, test } from "vite-plus/test";

import { paragraphText } from "../src/lib/text";
import type { Source } from "./cms-content";
import { convert, paragraphs, translations } from "./cms-content";

test("translation groups survive out-of-order files and missing English originals", () => {
    const [original, spanish, market, translation] = translations("guides", [
        { slug: "global", locale: "es", data: {} },
        { slug: "market", locale: "pt", data: {} },
        { slug: "market", locale: "es", data: {} },
        { slug: "global", locale: "en", data: {} },
    ]);
    expect(spanish?.translationOf).toBe(original?.id);
    expect(market?.translationOf).toBeUndefined();
    expect(translation?.translationOf).toBe(market?.id);
});

test("a guide in both YAML and MDX cannot silently replace one translation", () => {
    const page: Source = { slug: "same", locale: "es", data: {} };
    expect(() => translations("guides", [page, page])).toThrow("Duplicate translation");
});

test("standalone guide steps keep their original numbering", () => {
    expect(paragraphs(["3. Save {{price}}."]).map(paragraphText)).toEqual(["3. Save {{price}}."]);
});

test("guide tables preserve links and unresolved snippets inside cells", () => {
    const page = convert(
        "guides",
        "expenses",
        "es",
        {
            date: "2026-12-08",
            title: "Expenses",
            description: "Track",
            lead: "Track",
            faq: [],
        },
        "| Plan | Price |\n| --- | --- |\n| [Pro](/pricing#plans) | {{price}} |"
    );
    expect(page).toMatchObject({
        body: [
            {
                _type: "table",
                rows: [
                    expect.anything(),
                    { cells: [{ markDefs: [{ href: "/pricing#plans" }] }, { content: [{ text: "{{price}}" }] }] },
                ],
            },
        ],
    });
});
