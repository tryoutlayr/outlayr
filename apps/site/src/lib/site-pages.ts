import { DEFAULT_LOCALE, SITE_LOCALES, publishedLocales } from "@outlayr/shared/i18n";
import type { SiteLocale } from "@outlayr/shared/i18n";

import { collection } from "./cms";
import { hubs } from "./cms-paths";
import { copyFor } from "./copy";
import { hasKey } from "./has-key";
import { RATE_MARKETS } from "./rates";
import type { RateSlug } from "./rates";
import { CALCULATORS_UPDATED, PAGES_UPDATED } from "./site";

interface Page {
    path: string;
    updated: Date | null;
}

function staticPage(path: string, updated: Date | null) {
    return new Map(publishedLocales(path).map((locale) => [locale, { path, updated }]));
}

async function cmsPages(kind: keyof typeof hubs) {
    const hub = hubs[kind];
    const pages = new Map<string, Map<SiteLocale, Page>>();
    const lists = await Promise.all(
        SITE_LOCALES.map(async (locale) => {
            const entries = await collection(kind, locale);
            return { locale, entries };
        })
    );
    const index = new Map<SiteLocale, Page>();
    for (const { locale, entries } of lists) {
        for (const entry of entries) {
            if (!entry.slug) {
                continue;
            }
            const path = `${hub}/${entry.slug}`;
            const group = "translationGroup" in entry && entry.translationGroup ? String(entry.translationGroup) : path;
            const variants = pages.get(group) ?? new Map<SiteLocale, Page>();
            const editorial =
                ("updated" in entry && entry.updated) ||
                ("effective" in entry && entry.effective) ||
                ("checked" in entry && entry.checked) ||
                ("exports_checked" in entry && entry.exports_checked) ||
                ("date" in entry && entry.date);
            const updated = editorial ? new Date(editorial) : entry.updatedAt;
            variants.set(locale, { path, updated });
            pages.set(group, variants);
            const previous = index.get(locale)?.updated;
            if (hub && (!previous || previous < updated)) {
                index.set(locale, { path: hub, updated });
            }
        }
    }
    return [...(index.size ? [index] : []), ...pages.values()];
}

export async function sitePages(rateDays: ReadonlyMap<RateSlug, Date | null>) {
    const { pages: tools } = copyFor("tools", DEFAULT_LOCALE);
    const kinds = Object.keys(hubs).filter((kind) => hasKey(hubs, kind));
    const groups = await Promise.all(kinds.map(cmsPages));
    return [
        ...Object.entries(PAGES_UPDATED).map(([path, updated]) => staticPage(path, updated)),
        ...groups.flat(),
        ...Object.keys(tools).map((slug) =>
            staticPage(
                `/tools/${slug}`,
                hasKey(RATE_MARKETS, slug) ? (rateDays.get(slug) ?? null) : CALCULATORS_UPDATED
            )
        ),
    ];
}
