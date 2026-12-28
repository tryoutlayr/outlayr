import { SITE_LOCALES, isSiteLocale, localeFromPath, localizedPath, pathWithoutLocale } from "@outlayr/shared/i18n";
import type { SiteLocale } from "@outlayr/shared/i18n";

import { hubs, isCmsPath, preferredLocale } from "./cms-paths";
import { hasKey } from "./has-key";
import { marketFor } from "./markets";

type Kind = keyof typeof hubs;

export interface PublishedRow {
    group: string | null;
    kind: string;
    locale: string;
    slug: string;
}

interface Entry {
    group: string;
    locale: SiteLocale;
    slug: string;
}

const LOCAL = "http://local.invalid";

function cmsTarget(path: string): { kind: Kind; slug?: string } | undefined {
    const [first = "", slug, ...rest] = path.split("/").slice(1);
    if (rest.length > 0) {
        return;
    }
    if (slug === undefined && ["terms", "privacy", "delete-account"].includes(first)) {
        return { kind: "legal", slug: first };
    }
    const kind = Object.keys(hubs).find((key): key is Kind => hasKey(hubs, key) && hubs[key] === `/${first}`);
    return kind && { kind, slug };
}

// The same order the locale fallback redirect tries.
function order(path: string, locale: SiteLocale): SiteLocale[] {
    return [locale, preferredLocale(path), ...SITE_LOCALES];
}

/** Where a link to a CMS page lands once the locale fallback has run, so the page can link there directly. */
export function cmsLinks(rows: readonly PublishedRow[]) {
    const entries = new Map<Kind, Entry[]>();
    for (const { group, kind, locale, slug } of rows) {
        if (!hasKey(hubs, kind) || !isSiteLocale(locale) || (kind === "countries" && !marketFor(slug))) {
            continue;
        }
        const list = entries.get(kind) ?? [];
        list.push({ group: group ?? `${locale}:${slug}`, locale, slug });
        entries.set(kind, list);
    }

    function resolve(path: string, locale: SiteLocale): string | undefined {
        const target = cmsTarget(path);
        const list = target && entries.get(target.kind);
        if (!target || !list) {
            return;
        }
        if (target.slug === undefined) {
            const found = order(path, locale).find((candidate) => list.some((entry) => entry.locale === candidate));
            return found && localizedPath(path, found);
        }
        const { slug } = target;
        const named =
            list.find((entry) => entry.slug === slug && entry.locale === locale) ??
            list.find((entry) => entry.slug === slug);
        const group = named && list.filter((entry) => entry.group === named.group);
        const found =
            group &&
            order(path, locale).flatMap((candidate) => group.find((entry) => entry.locale === candidate) ?? [])[0];
        return found && localizedPath(`${hubs[target.kind]}/${found.slug}`, found.locale);
    }

    return {
        /** Whether a page is published in this very language, with no fallback to another. */
        has(path: string, locale: SiteLocale): boolean {
            const target = cmsTarget(path);
            return (
                (target && entries.get(target.kind))?.some(
                    (entry) => entry.locale === locale && (target.slug === undefined || entry.slug === target.slug)
                ) ?? false
            );
        },
        /** The href to write for an internal link, or undefined to leave it as is. */
        href(href: string): string | undefined {
            if (!href.startsWith("/") || href.startsWith("//")) {
                return;
            }
            const url = new URL(href, LOCAL);
            const path = pathWithoutLocale(url.pathname);
            if (!isCmsPath(path)) {
                return;
            }
            const resolved = resolve(path, localeFromPath(url.pathname));
            return resolved && `${resolved}${url.search}${url.hash}`;
        },
    };
}
