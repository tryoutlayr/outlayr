import { isPublished } from "@outlayr/shared/i18n";
import type { SiteLocale } from "@outlayr/shared/i18n";

import { pageLinks } from "@/lib/answers";
import { collection } from "@/lib/cms";
import { hubs } from "@/lib/cms-paths";
import type { PageRef } from "@/lib/site";
import { cardName, pagesLinkedIn, relatedPages, tieredLinks } from "@/lib/tiered-links";
import type { TieredLink } from "@/lib/tiered-links";

// Reading each collection also ties the cached page to it, so publishing or removing a target renders the page again.
async function publishedLinks(links: readonly TieredLink[], locale: SiteLocale) {
    const kinds = (["posts", "guides", "countries", "compare", "help"] as const).filter((kind) =>
        links.some(([to]) => to.startsWith(`${hubs[kind]}/`))
    );
    const pages = await Promise.all(
        kinds.map(async (kind) => {
            const entries = await collection(kind, locale);
            return entries.map(({ slug }) => `${hubs[kind]}/${slug}`);
        })
    );
    const cms = new Set(pages.flat());
    return links.filter(([to]) =>
        kinds.some((kind) => to.startsWith(`${hubs[kind]}/`)) ? cms.has(to) : isPublished(to, locale)
    );
}

/** A page's related cards and the tiered links that neither they nor the text in `json` already carry. */
export async function internalLinks(
    page: PageRef,
    locale: SiteLocale,
    { json, related }: { json: string; related: readonly PageRef[] }
) {
    const linked = pagesLinkedIn(json);
    const found = await pageLinks(relatedPages(page, locale, { linked, related }), locale);
    const cards = found.map((card) => ({ ...card, name: cardName(page, card.path, locale) ?? card.name }));
    const taken = new Set([...linked, ...cards.map(({ path }) => path)]);
    return { cards, linked, links: await publishedLinks(tieredLinks(page, locale, taken), locale) };
}
