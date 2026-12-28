import { isPublished, pathWithoutLocale } from "@outlayr/shared/i18n";
import { describe, expect, it } from "vite-plus/test";

import { isCmsPath } from "./cms-paths";
import type { PageRef } from "./site";
import {
    CARDS,
    LINKS,
    TOPICS,
    leadsDown,
    pagesLinkedIn,
    relatedPages,
    tierOf,
    tieredLinks,
    topicPosts,
} from "./tiered-links";

const LOCALES = ["en", "es", "pt", "fr", "de"] as const;

const entries = LOCALES.flatMap((locale) => [
    ...Object.entries(LINKS[locale] ?? {}).map(([page, links]) => ({
        locale,
        page,
        targets: [...links.map(([to]) => to), ...(CARDS[locale]?.[page] ?? [])],
    })),
    ...(TOPICS[locale] ?? []).flatMap(({ pillar: [to], posts }) =>
        posts.map((slug) => ({ locale, page: `/blog/${slug}`, targets: [to] }))
    ),
]);

describe("the link maps", () => {
    it.each(entries)(
        "$locale $page links once to each target, in its language, level or up",
        ({ locale, page, targets }) => {
            expect(new Set(targets).size).toBe(targets.length);
            expect(targets).not.toContain(page);
            for (const path of [page, ...targets]) {
                expect(pathWithoutLocale(path)).toBe(path);
                expect(tierOf(path)).toBeDefined();
                expect(isCmsPath(path) || isPublished(path, locale)).toBe(true);
            }
            for (const target of targets) {
                expect(tierOf(target)).toBeLessThanOrEqual(tierOf(page) ?? 0);
            }
        }
    );

    it("gives each replacement card to a page that has links of its own", () => {
        for (const locale of LOCALES) {
            expect(Object.keys(LINKS[locale] ?? {})).toEqual(expect.arrayContaining(Object.keys(CARDS[locale] ?? {})));
        }
    });

    it("files each post under one topic", () => {
        for (const locale of LOCALES) {
            const posts = (TOPICS[locale] ?? []).flatMap((topic) => topic.posts);
            expect(new Set(posts).size).toBe(posts.length);
        }
    });
});

it("spots links from a page that sells to one that informs, however they are written", () => {
    expect(leadsDown("/es/guides/budget-planner", "/es/tools/50-30-20-budget-calculator#faq")).toBe(true);
    expect(leadsDown("/guides/best-expense-tracker-apps", "https://tryoutlayr.com/blog/gastos-hormiga")).toBe(true);
    expect(leadsDown("/guides/budget-planner", "/guides/how-to-track-expenses")).toBe(true);
    expect(leadsDown("/guides/budget-planner", "https://example.com/blog/post")).toBe(false);
    expect(leadsDown("/guides", "/guides/how-to-track-expenses")).toBe(false);
    expect(leadsDown("/guides/how-to-track-expenses", "/blog/gastos-hormiga")).toBe(false);
    expect(leadsDown("/privacy", "/support")).toBe(false);
});

it("drops links the page already has and pages its language lacks", () => {
    const linked = pagesLinkedIn(
        JSON.stringify([
            { markDefs: [{ _type: "link", href: "/es/compare/spendee" }] },
            "Compare [plans](/pricing#pro) first",
        ])
    );
    const show = (published: (path: PageRef) => boolean) =>
        tieredLinks("/compare/wallet", "en", { linked, published }).map(([to]) => to);
    expect(show(() => true)).toEqual(["/guides/multi-currency-expense-tracker"]);
    expect(show((path) => !path.startsWith("/guides"))).toEqual([]);
});

it("trades a Tier 2 page's informational cards and leaves a Tier 3 page's alone", () => {
    const related = ["/compare/ynab", "/tools/50-30-20-budget-calculator"] as const;
    const linked = new Set<string>();
    expect(relatedPages("/guides/budget-planner", "en", { linked, related })).toEqual([
        "/compare/ynab",
        "/compare/goodbudget",
    ]);
    expect(relatedPages("/guides/50-30-20-rule", "en", { linked, related })).toEqual(related);
});

it("walks a topic from the post after this one", () => {
    expect(topicPosts("what-happened-to-truebill", "en")).toEqual([
        "monarch-vs-rocket-money",
        "free-rocket-money-alternative",
    ]);
    expect(topicPosts("a-post-with-no-topic", "en")).toEqual([]);
});
