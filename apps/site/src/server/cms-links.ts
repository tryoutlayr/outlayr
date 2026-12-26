import { env, waitUntil } from "cloudflare:workers";

import { cmsLinks } from "@/lib/cms-links";
import type { PublishedRow } from "@/lib/cms-links";
import { hubs } from "@/lib/cms-paths";

const FRESH_FOR_MS = 60 * 1000;

// Kinds are this file's own constants, so they can name the tables. D1 caps a compound SELECT at 5 terms.
const PUBLISHED = Object.keys(hubs).map(
    (kind) =>
        `SELECT '${kind}' AS kind, slug, locale, translation_group AS "group" FROM "ec_${kind}" WHERE status = 'published' AND deleted_at IS NULL AND slug IS NOT NULL`
);

let cached: { expires: number; links: Promise<ReturnType<typeof cmsLinks> | null> } | undefined;

export function loadLinks() {
    if (cached && cached.expires > Date.now()) {
        return cached.links;
    }
    const links = env.DB.batch<PublishedRow>(PUBLISHED.map((query) => env.DB.prepare(query)))
        .then((tables) => cmsLinks(tables.flatMap(({ results }) => results)))
        .catch(() => null);
    // Other requests share this read, so it must outlive the one that started it.
    waitUntil(links);
    cached = { expires: Date.now() + FRESH_FOR_MS, links };
    return links;
}

/**
 * Points CMS links at the language the locale fallback would serve, instead of a redirect.
 * Prerendered pages cannot ask the CMS at build time, so this runs on every HTML response.
 */
export async function linkPublishedPages(response: Response): Promise<Response> {
    if (!response.headers.get("content-type")?.startsWith("text/html")) {
        return response;
    }
    const links = await loadLinks();
    if (!links) {
        return response;
    }
    return new HTMLRewriter()
        .on("a[href]", {
            element(element) {
                const href = element.getAttribute("href");
                const next = href && links.href(href);
                if (next && next !== href) {
                    element.setAttribute("href", next);
                }
            },
        })
        .transform(response);
}
