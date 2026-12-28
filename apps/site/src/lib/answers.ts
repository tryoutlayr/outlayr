import { isPublished } from "@outlayr/shared/i18n";
import type { SiteLocale } from "@outlayr/shared/i18n";
import * as Option from "effect/Option";
import { isObjectOrArray, isString } from "effect/Predicate";
import type { PortableTextBlock } from "emdash";

import type { AnswerItem } from "@/components/answer-hub";
import { decodeGuideTable } from "@/server/guide-table";

import type { Compare, Country, Guide, Help, GuideMoreBlock } from "../../emdash-env";
import { collection } from "./cms";
import { copyFor } from "./copy";
import { lastEdited } from "./last-edited";
import type { PageRef } from "./site";
import { linkedText, paragraphText } from "./text";

const SNIPPET = /\{\{([\w.-]+)\}\}/gu;

export async function fillSnippets<T extends object>(data: T, locale: SiteLocale): Promise<T> {
    const entries = await collection("snippets", locale);
    const snippets = new Map(entries.flatMap((entry) => (entry.items ?? []).map(({ name, value }) => [name, value])));
    const filled = structuredClone(data);
    const nodes: object[] = [filled];
    for (const input of nodes) {
        for (const [key, value] of Object.entries(input)) {
            if (isString(value)) {
                const text = value.replaceAll(SNIPPET, (_, name: string) => {
                    const snippet = snippets.get(name);
                    if (snippet === undefined) {
                        throw new Error(`Missing ${locale} snippet ${name}`);
                    }
                    return snippet;
                });
                Reflect.set(input, key, text);
            } else if (isObjectOrArray(value)) {
                nodes.push(value);
            }
        }
    }
    return filled;
}

function paragraphs(blocks: PortableTextBlock[]) {
    return blocks.map(paragraphText);
}

function sections(items: GuideMoreBlock[] | undefined) {
    return (items ?? []).map(({ anchor, title, body, sources }) => ({
        id: anchor,
        title,
        body: body.map(linkedText),
        sources: sources?.map(({ url }) => url),
    }));
}

function paths(items: { path: string }[] | undefined) {
    return (items ?? [])
        .map(({ path }) => path)
        .filter((path): path is PageRef => path.startsWith("/") && !path.startsWith("//"));
}

function table(page: Guide) {
    if (!page.table) {
        return;
    }
    const grid = Option.getOrThrow(decodeGuideTable(page.table));
    const { header, ...rows } = grid;
    if (!header) {
        return;
    }
    const width = [header.cell1, header.cell2, header.cell3].findLastIndex((cell) => cell !== undefined) + 1;
    const cells = (row: typeof header) => [row.cell1 ?? "", row.cell2 ?? "", row.cell3 ?? ""].slice(0, width);
    return {
        caption: page.table_caption ?? "",
        corner: header.label ?? "",
        columns: cells(header),
        rows: Object.entries(rows)
            .toSorted(([a], [b]) => Number(a.slice(3)) - Number(b.slice(3)))
            .map(([, row]) => ({ label: row.label ?? "", cells: cells(row) })),
    };
}

function facts(items: Guide["facts"]) {
    return (items ?? []).map((item) => ({ ...item, source: item.source ?? undefined }));
}

function common(page: Guide | Compare | Country | Help) {
    const { title, lead, slug, faq, description, meta_title, updated, updatedAt } = page;
    if (!slug) {
        throw new Error(`Missing slug for ${title}`);
    }
    return {
        title,
        lead,
        slug,
        faq: faq ?? [],
        meta: { title: meta_title ?? title, description: description ?? lead },
        updated: new Date(updated ?? updatedAt),
        // JSON-LD dateModified must match the sitemap lastmod; `updated` stays the visible date.
        lastEdited: lastEdited(page),
    };
}

export function comparison(page: Compare) {
    const base = common(page);
    const { rival, site, source, summary, verdict, crosslink } = page;
    const checked = new Date(page.checked ?? base.updated);
    const exportsChecked = new Date(page.exports_checked ?? base.updated);
    const revised = base.updated > checked && base.updated > exportsChecked;
    return {
        ...base,
        rival,
        site,
        source,
        summary,
        verdict,
        crosslink,
        checked: revised ? base.updated : checked,
        exportsChecked: revised ? base.updated : exportsChecked,
        related: paths(page.related),
        rows: page.rows ?? [],
        moving: facts(page.moving),
        bestFor: { outlayr: page.best_for_outlayr, rival: page.best_for_rival },
        fit: { outlayr: paragraphs(page.fit_outlayr), rival: paragraphs(page.fit_rival) },
    };
}

export function country(page: Country) {
    return {
        ...common(page),
        country: page.country,
        sections: sections(page.sections),
        links: paths(page.links),
        facts: facts(page.facts),
        summary: {
            currencies: page.summary_currencies,
            installments: page.summary_installments,
            rates: page.summary_rates,
        },
    };
}

export function help(page: Help) {
    return {
        ...common(page),
        date: new Date(page.date ?? page.createdAt),
        more: sections(page.more),
        related: paths(page.related),
        steps: (page.steps ?? []).map(({ anchor, title, items }) => ({
            id: anchor,
            title,
            items: (items ?? []).map(({ item }) => item),
        })),
    };
}

export function guide(page: Guide) {
    const base = common(page);
    return {
        ...base,
        body: page.body,
        date: new Date(page.date ?? page.createdAt),
        checked: new Date(page.checked ?? base.updated),
        metaTitle: page.meta_title,
        description: base.meta.description,
        related: paths(page.related),
        downloads: page.downloads,
        apps: page.apps?.length
            ? page.apps.map((app) => ({
                  name: app.name,
                  slug: app.app_slug,
                  summary: app.summary,
                  facts: (app.facts ?? []).map((item) => ({
                      ...item,
                      source: item.source ?? undefined,
                      short: item.short ?? undefined,
                  })),
              }))
            : undefined,
        columns: page.columns?.map(({ label }) => label),
        facts: facts(page.facts),
        more: sections(page.more),
        picked: page.picked && page.picked.map(linkedText),
        plateAlt: page.plate_alt,
        sources: page.sources,
        steps: page.steps,
        table: table(page),
        takeaways: page.takeaways?.map(({ text }) => text),
        reading: page.reading_href
            ? {
                  href: page.reading_href,
                  title: page.reading_title ?? "",
                  label: page.reading_label ?? "",
                  before: page.reading_before ?? "",
                  link: page.reading_link ?? "",
                  after: page.reading_after ?? "",
              }
            : undefined,
    };
}

interface Answers {
    compare: ReturnType<typeof comparison>;
    countries: ReturnType<typeof country>;
    guides: ReturnType<typeof guide>;
    help: ReturnType<typeof help>;
}
export type AnswerPage<K extends keyof Answers> = Answers[K];

export async function answerPages<K extends keyof Answers>(kind: K, locale: SiteLocale) {
    const pages = await collection(kind, locale);
    return fillSnippets(
        pages
            .filter((page): page is typeof page & { slug: string } => page.slug !== null)
            .toSorted((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity)),
        locale
    );
}

export async function guideCards(locale: SiteLocale) {
    const pages = await answerPages("guides", locale);
    return pages.map(guide);
}

export async function pageLinks(refs: readonly PageRef[], locale: SiteLocale): Promise<AnswerItem[]> {
    const { footer } = copyFor("site", locale);
    const { pages: tools } = copyFor("tools", locale);
    const linksTo = (prefix: string) => refs.some((ref) => ref.startsWith(prefix));
    const [compare, countries, guides] = await Promise.all([
        linksTo("/compare/") ? answerPages("compare", locale) : [],
        linksTo("/countries/") ? answerPages("countries", locale) : [],
        linksTo("/guides/") ? answerPages("guides", locale) : [],
    ]);
    const cards = new Map<string, AnswerItem>();
    for (const { lead, slug, title } of countries) {
        cards.set(`/countries/${slug}`, { name: title, path: `/countries/${slug}`, text: lead });
    }
    for (const { lead, slug, title } of guides) {
        cards.set(`/guides/${slug}`, { kicker: footer.guides, name: title, path: `/guides/${slug}`, text: lead });
    }
    for (const { slug, summary, title } of compare) {
        cards.set(`/compare/${slug}`, { kicker: footer.compare, name: title, path: `/compare/${slug}`, text: summary });
    }
    for (const [slug, { lead, title }] of Object.entries(tools)) {
        if (isPublished(`/tools/${slug}`, locale)) {
            cards.set(`/tools/${slug}`, { kicker: footer.tools, name: title, path: `/tools/${slug}`, text: lead });
        }
    }
    return refs.flatMap((ref) => cards.get(ref) ?? []);
}
