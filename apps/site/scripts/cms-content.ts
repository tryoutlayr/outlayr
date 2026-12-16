import { DEFAULT_LOCALE, SITE_LOCALES } from "@outlayr/shared/i18n";
import type { SiteLocale } from "@outlayr/shared/i18n";
import { markdownToPortableText } from "emdash/client";

import { hasKey } from "../src/lib/has-key";
import {
    compareUpdated,
    COUNTRIES_UPDATED,
    EXPORTS_CHECKED,
    guideUpdated,
    GUIDES_PUBLISHED,
    HELP_PUBLISHED,
    HELP_UPDATED,
    LEGAL_DAYS,
    listChecked,
    revised,
    rivalChecked,
} from "./cms-dates";
import { order } from "./cms-order";
import { schemas } from "./cms-schemas";

export interface Source {
    slug: string;
    locale: SiteLocale;
    data: object;
}

export function translations(collection: string, pages: Source[]) {
    const sources = new Map<string, string>();
    const seen = new Set<string>();
    const locales = [DEFAULT_LOCALE, ...SITE_LOCALES];
    return pages
        .toSorted((a, b) => locales.indexOf(a.locale) - locales.indexOf(b.locale))
        .map(({ slug, locale, data }) => {
            const id = `${collection}-${slug}-${locale}`;
            if (seen.has(id)) {
                throw new Error(`Duplicate translation ${id}`);
            }
            seen.add(id);
            const translationOf = sources.get(slug);
            if (!translationOf) {
                sources.set(slug, id);
            }
            return {
                id,
                slug: collection === "snippets" ? undefined : slug,
                locale,
                translationOf,
                status: "published",
                data,
            };
        });
}

const datetime = (day: string) => new Date(day).toISOString();
// Each array item is a standalone paragraph, including its literal step number.
const step = /^(\d+)\.(?=\s)/u;
export const paragraphs = (lines: string[]) =>
    lines.flatMap((line) => markdownToPortableText(line.replace(step, "$1\\.")));
const paths = (links: string[]) => links.map((path) => ({ path }));

function sections(items: { id: string; title: string; body: string[]; sources?: string[] }[]) {
    return items.map(({ id, title, body, sources }) => ({
        _type: "section",
        _version: 1,
        _key: id,
        anchor: id,
        title,
        body: paragraphs(body),
        sources: sources?.map((url) => ({ url })),
    }));
}

function gridRow(label: string, cells: string[]) {
    if (cells.length > 3) {
        throw new Error("Guide table exceeds three data columns");
    }
    const [cell1, cell2, cell3] = cells;
    return { label, cell1, cell2, cell3 };
}

function guideFields(raw: unknown, slug: string, locale: SiteLocale) {
    const {
        apps,
        columns,
        downloads,
        facts,
        faq,
        lead,
        meta,
        more,
        picked,
        plateAlt,
        reading,
        related,
        sources,
        steps,
        table,
        takeaways,
        title,
    } = schemas.guides.parse(raw);
    if (!hasKey(GUIDES_PUBLISHED, slug)) {
        throw new Error(`Missing publication date for ${slug}`);
    }
    if (table && table.rows.length > 10) {
        throw new Error("Guide table exceeds ten rows");
    }
    return {
        title,
        lead,
        faq,
        downloads,
        facts,
        sources,
        steps,
        description: meta.description,
        meta_title: meta.title,
        date: GUIDES_PUBLISHED[slug],
        updated: revised(`/guides/${slug}`, locale, guideUpdated(slug)),
        checked: listChecked(slug),
        related: paths(related),
        more: sections(more),
        picked: picked && paragraphs(picked),
        plate_alt: plateAlt,
        columns: columns?.map((label) => ({ label })),
        takeaways: takeaways?.map((text) => ({ text })),
        apps: apps?.map(({ slug: appSlug, ...app }) => ({
            ...app,
            _type: "app",
            _version: 1,
            _key: appSlug,
            app_slug: appSlug,
        })),
        reading_title: reading?.title,
        reading_label: reading?.label,
        reading_href: reading?.href,
        reading_link: reading?.link,
        reading_before: reading?.before,
        reading_after: reading?.after,
        table_caption: table?.caption,
        table: table && {
            header: gridRow(table.corner, table.columns),
            ...Object.fromEntries(
                table.rows.map(({ label, cells }, index) => [`row${index + 1}`, gridRow(label, cells)])
            ),
        },
    };
}

export function convert(collection: string, slug: string, locale: SiteLocale, raw: unknown, markdown?: string) {
    const path = `/${collection}/${slug}`;
    const index = order.indexOf(path);
    const position = index === -1 ? order.length : index;
    const body = markdown === undefined ? undefined : markdownToPortableText(markdown);
    switch (collection) {
        case "posts": {
            const { date, published, figure, shipped, ...post } = schemas.posts.parse(raw);
            return {
                ...post,
                body,
                date: datetime(date),
                published: published && datetime(published),
                shipped: shipped.map((item) => ({ ...item, date: datetime(item.date) })),
                figure_from_label: figure?.from.label,
                figure_from_value: figure?.from.value,
                figure_to_label: figure?.to.label,
                figure_to_value: figure?.to.value,
            };
        }
        case "legal": {
            if (!hasKey(LEGAL_DAYS, slug)) {
                throw new Error(`Missing effective date for ${slug}`);
            }
            return { ...schemas.legal.parse(raw), body, effective: LEGAL_DAYS[slug] };
        }
        case "guides": {
            if (!body) {
                return { ...guideFields(raw, slug, locale), position };
            }
            const { date, updated, metaTitle, related, ...doc } = schemas.guideDocs.parse(raw);
            return {
                ...doc,
                body,
                date: datetime(date),
                updated: datetime(updated ?? date),
                meta_title: metaTitle,
                related: paths(related),
                position,
            };
        }
        case "help": {
            const { more, meta, steps, related, ...page } = schemas.help.parse(raw);
            return {
                ...page,
                position,
                meta_title: meta.title,
                description: meta.description,
                more: sections(more),
                related: paths(related),
                date: HELP_PUBLISHED,
                updated: HELP_UPDATED,
                steps: steps.map(({ id, title, items }) => ({
                    _type: "instructions",
                    _key: id,
                    _version: 1,
                    anchor: id,
                    title,
                    items: items.map((item) => ({ item })),
                })),
            };
        }
        case "compare": {
            const { bestFor, fit, meta, related, ...page } = schemas.compare.parse(raw);
            return {
                ...page,
                position,
                meta_title: meta.title,
                description: meta.description,
                related: paths(related),
                best_for_outlayr: bestFor.outlayr,
                best_for_rival: bestFor.rival,
                fit_outlayr: paragraphs(fit.outlayr),
                fit_rival: paragraphs(fit.rival),
                checked: rivalChecked(slug),
                exports_checked: EXPORTS_CHECKED,
                updated: revised(path, locale, compareUpdated(slug)),
                crosslink:
                    locale === "es" && slug === "fintonic"
                        ? "¿Buscas más opciones? Mira las [alternativas a Fintonic](/guides/fintonic-alternatives), con y sin conectar el banco."
                        : undefined,
            };
        }
        case "countries": {
            const { summary, meta, links, sections: items, ...page } = schemas.countries.parse(raw);
            return {
                ...page,
                position,
                meta_title: meta.title,
                description: meta.description,
                updated: COUNTRIES_UPDATED,
                links: paths(links),
                sections: sections(items),
                summary_currencies: summary.currencies,
                summary_installments: summary.installments,
                summary_rates: summary.rates,
            };
        }
        default: {
            throw new Error(`Unknown collection ${collection}`);
        }
    }
}
