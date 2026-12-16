import { DEFAULT_LOCALE, fallbackLocale, localizedPath } from "@outlayr/shared/i18n";
import type { SiteLocale } from "@outlayr/shared/i18n";

import { hasKey } from "./has-key";
import { marketFor } from "./markets";

export const hubs = {
    posts: "/blog",
    guides: "/guides",
    countries: "/countries",
    compare: "/compare",
    help: "/help",
    legal: "",
} as const;

export function affectedCmsPaths(collection: string, slug: string, locale: SiteLocale) {
    if (!hasKey(hubs, collection) || (collection === "countries" && !marketFor(slug))) {
        return [];
    }
    const hub = hubs[collection];
    const page = localizedPath(`${hub}/${slug}`, locale);
    return hub ? [page, localizedPath(hub, locale)] : [page];
}

const CMS_PATH = /^\/(?:(?:blog|guides|help|countries|compare)(?:\/|$)|(?:terms|privacy|delete-account)$)/u;

export function isCmsPath(path: string) {
    return CMS_PATH.test(path);
}

// Country searches and the Cashea guide target Spanish speakers first.
export function preferredLocale(path: string): SiteLocale {
    if (!isCmsPath(path)) {
        return fallbackLocale(path);
    }
    return path === "/countries" || path.startsWith("/countries/") || path === "/guides/how-to-pay-cashea"
        ? "es"
        : DEFAULT_LOCALE;
}

// Publishing a translation can change the destination without changing the requested URL.
export function localeFallback(method: string, location: string) {
    return new Response(null, {
        status: method === "GET" || method === "HEAD" ? 302 : 307,
        headers: { "cache-control": "private, no-store", location },
    });
}
