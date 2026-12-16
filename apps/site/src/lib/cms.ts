import { SITE_LOCALES, isSiteLocale, localizedPath } from "@outlayr/shared/i18n";
import type { SiteLocale } from "@outlayr/shared/i18n";
import { getEmDashCollection, getEmDashEntry, getTranslations } from "emdash";
import type { EmDashCollections } from "emdash";

import { localeFallback, preferredLocale } from "@/lib/cms-paths";

import { cacheContent, cmsRequest } from "./cms-request";
import { marketFor } from "./markets";

export const hubs = {
    posts: "/blog",
    guides: "/guides",
    countries: "/countries",
    compare: "/compare",
    help: "/help",
    legal: "",
} as const;
type Kind = keyof typeof hubs;

export async function collection<K extends keyof EmDashCollections>(kind: K, locale: SiteLocale, limit?: number) {
    const { entries, error, cacheHint } = await getEmDashCollection<K, EmDashCollections[K]>(kind, { locale, limit });
    if (error) {
        throw error;
    }
    cacheContent(cacheHint);
    const pages = entries.map((entry) => entry.data);
    return kind === "countries" ? pages.filter((page) => page.slug && marketFor(page.slug)) : pages;
}

async function route(path: string, locale: SiteLocale) {
    const request = cmsRequest.getStore();
    if (!request) {
        throw new Error("Missing CMS request");
    }
    const {
        paths,
        context: { url, cache, request: incoming },
    } = request;
    if (paths.get(locale) === path) {
        request.comparisons = await navigationLabels("compare", locale);
        return;
    }
    if (cache.enabled) {
        cache.set(false);
    }
    const target = [locale, preferredLocale(path), ...SITE_LOCALES].find((candidate) => paths.has(candidate));
    const destination = target && paths.get(target);
    if (!target || !destination) {
        return new Response(null, { status: 404 });
    }
    return localeFallback(incoming.method, localizedPath(destination, target) + url.search);
}

export async function cmsHub(kind: Exclude<Kind, "legal">, locale: SiteLocale) {
    const available = await Promise.all(
        SITE_LOCALES.map(async (candidate) => {
            const pages = await collection(kind, candidate, kind === "countries" ? undefined : 1);
            return pages.length > 0;
        })
    );
    const paths = cmsRequest.getStore()?.paths;
    for (const [index, candidate] of SITE_LOCALES.entries()) {
        if (available[index]) {
            paths?.set(candidate, hubs[kind]);
        }
    }
    return route(hubs[kind], locale);
}

export async function detail<K extends Kind>(
    kind: K,
    slug: string,
    locale: SiteLocale
): Promise<EmDashCollections[K] | Response> {
    const path = `${hubs[kind]}/${slug}`;
    const lookup = async (candidate: SiteLocale) => {
        const result = await getEmDashEntry<K, EmDashCollections[K]>(kind, slug, { locale: candidate });
        if (result.error) {
            throw result.error;
        }
        cacheContent(result.cacheHint);
        return result;
    };
    // A translation publishing or disappearing also changes the alternates on all its siblings.
    cacheContent({ tags: [kind] });
    const requested = await lookup(locale);
    if (requested.entry && requested.isPreview) {
        return requested.entry.data;
    }
    let { entry } = requested;
    if (!entry) {
        const others = SITE_LOCALES.filter((candidate) => candidate !== locale);
        const results = await Promise.all(others.map(lookup));
        entry = results.find((result) => result.entry)?.entry ?? null;
    }
    if (!entry) {
        const cache = cmsRequest.getStore()?.context.cache;
        if (cache?.enabled) {
            cache.set(false);
        }
        return new Response(null, { status: 404 });
    }
    const { error, translations } = await getTranslations(kind, entry.data.id);
    if (error) {
        throw error;
    }
    const paths = cmsRequest.getStore()?.paths;
    for (const translation of translations) {
        if (
            translation.status === "published" &&
            translation.slug &&
            (kind !== "countries" || marketFor(translation.slug)) &&
            isSiteLocale(translation.locale)
        ) {
            paths?.set(translation.locale, `${hubs[kind]}/${translation.slug}`);
        }
    }
    return (await route(path, locale)) ?? entry.data;
}

// Navigation also renders on country-specific pages, where only visitorCountry can opt in to caching.
export async function navigationLabels(kind: "guides" | "compare", locale: SiteLocale) {
    const { entries, error, cacheHint } = await getEmDashCollection<typeof kind, EmDashCollections[typeof kind]>(kind, {
        locale,
    });
    if (error) {
        throw error;
    }
    if (cmsRequest.getStore()?.paths.size) {
        cacheContent(cacheHint);
    }
    const labels = new Map<string, string>();
    for (const { data } of entries) {
        if (data.slug) {
            labels.set(data.slug, data.link_label ?? data.title);
        }
    }
    return labels;
}
