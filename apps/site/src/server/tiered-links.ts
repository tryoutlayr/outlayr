import { isPublished } from "@outlayr/shared/i18n";
import type { SiteLocale } from "@outlayr/shared/i18n";

import { pageLinks } from "@/lib/answers";
import { isCmsPath } from "@/lib/cms-paths";
import { skipCache } from "@/lib/cms-request";
import type { PageRef } from "@/lib/site";
import { ownWords, pagesLinkedIn, relatedPages, tieredLinks } from "@/lib/tiered-links";

import { loadLinks } from "./cms-links";

/** A page's related cards and tiered links, each target once across them and the text in `json`. */
export async function internalLinks(
    page: PageRef,
    locale: SiteLocale,
    { json, related }: { json: string; related: readonly PageRef[] }
) {
    const linked = pagesLinkedIn(json);
    const [found, cms] = await Promise.all([
        pageLinks(relatedPages(page, locale, { linked, related }), locale),
        loadLinks(),
    ]);
    if (!cms) {
        skipCache();
    }
    const cards = found.map((card) => ({ ...card, name: ownWords(page, card.path, locale, "card") ?? card.name }));
    const links = tieredLinks(page, locale, {
        linked: new Set([...linked, ...cards.map(({ path }) => path)]),
        published: (path) => (isCmsPath(path) ? (cms?.has(path, locale) ?? false) : isPublished(path, locale)),
    });
    return { cards, linked, links };
}
