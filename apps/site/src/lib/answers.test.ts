import { describe, expect, it } from "vite-plus/test";

import type { Guide, Help } from "../../emdash-env";
import { guide, help } from "./answers";
import { lastEdited } from "./last-edited";

const iso = (date: Date) => date.toISOString().slice(0, 10);

describe("answer pages", () => {
    it("dates JSON-LD by the last CMS edit, like the sitemap, while the visible date stays editorial", () => {
        const page: Help = {
            id: "help-1",
            slug: "import-csv",
            status: "published",
            title: "Import a CSV",
            lead: "Bring your bank export in.",
            updated: "2026-12-03",
            createdAt: new Date("2026-11-20T03:00:00Z"),
            updatedAt: new Date("2026-12-10T05:30:00Z"),
            publishedAt: new Date("2026-11-20T03:00:00Z"),
        };
        const data = help(page);
        expect(iso(data.updated)).toBe("2026-12-03");
        expect(data.lastEdited).toEqual(lastEdited(page));
        expect(iso(data.lastEdited)).toBe("2026-12-10");
    });

    it("keeps links to the site in guide prose, which used to publish as plain text", () => {
        const page: Guide = {
            id: "guide-1",
            slug: "budget-categories",
            status: "published",
            title: "Budget categories",
            lead: "The list to start with.",
            createdAt: new Date("2026-11-20T03:00:00Z"),
            updatedAt: new Date("2026-11-20T03:00:00Z"),
            publishedAt: new Date("2026-11-20T03:00:00Z"),
            picked: [
                {
                    _type: "block",
                    _key: "a",
                    markDefs: [
                        { _type: "link", _key: "in", href: "/pricing" },
                        { _type: "link", _key: "out", href: "https://example.com" },
                    ],
                    children: [
                        { _type: "span", _key: "b", text: "See " },
                        { _type: "span", _key: "c", text: "pricing", marks: ["in"] },
                        { _type: "span", _key: "d", text: " or " },
                        { _type: "span", _key: "e", text: "this", marks: ["strong", "out"] },
                    ],
                },
            ],
        };
        expect(guide(page).picked).toEqual(["See [pricing](/pricing) or this"]);
    });
});
