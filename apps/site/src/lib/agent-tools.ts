import { isPublished, pageUrl } from "@outlayr/shared/i18n";
import type { SiteLocale } from "@outlayr/shared/i18n";

import { answerPages, guideCards } from "./answers";
import { collection } from "./cms";
import { copyFor } from "./copy";
import { usPrices } from "./pro-prices";

export interface SitePage {
    description?: string;
    path: string;
    title: string;
    url: string;
}

/** What scripts/webmcp.ts knows about the site, served at /agent-tools/<locale>.json. */
export interface AgentSite {
    answers: readonly { answer: string; question: string }[];
    pages: readonly SitePage[];
}

async function sitePages(locale: SiteLocale): Promise<Omit<SitePage, "url">[]> {
    const home = copyFor("home", locale);
    const pricing = copyFor("pricing", locale);
    const about = copyFor("about", locale);
    const brand = copyFor("brand", locale);
    const support = copyFor("support", locale);
    const faq = copyFor("faq", locale);
    const open = copyFor("open", locale);

    const { hubs } = copyFor("answers", locale);
    const { hub: countriesHub } = copyFor("countries", locale);
    const tools = copyFor("tools", locale);
    const [compare, countries, guides, legal, posts, help] = await Promise.all([
        answerPages("compare", locale),
        answerPages("countries", locale),
        guideCards(locale),
        collection("legal", locale),
        collection("posts", locale),
        answerPages("help", locale),
    ]);
    const fixed = [
        { description: home.meta.description, path: "/", title: home.meta.title },
        {
            description: pricing.meta.description(usPrices(locale)),
            path: "/pricing",
            title: pricing.meta.title,
        },
        { description: about.meta.description, path: "/about", title: about.meta.title },
        { description: brand.meta.description, path: "/brand", title: brand.meta.title },
        { description: support.meta.description, path: "/support", title: support.meta.title },
        { description: faq.lead, path: "/faq", title: faq.meta.title },
        { description: open.meta.description, path: "/open", title: open.meta.title },
        { description: tools.hub.lead, path: "/tools", title: tools.hub.meta.title },
        ...Object.entries(tools.pages).map(([slug, page]) => ({
            description: page.lead,
            path: `/tools/${slug}`,
            title: page.meta.title,
        })),
    ];
    return [
        ...fixed.filter((page) => isPublished(page.path, locale)),
        ...legal.map(({ slug, title, description }) => ({ path: `/${slug}`, title, description })),
        ...posts.map(({ slug, title, description }) => ({ path: `/blog/${slug}`, title, description })),
        ...help.map(({ slug, title, lead }) => ({ path: `/help/${slug}`, title, description: lead })),
        ...(posts.length ? [{ path: "/blog", title: copyFor("blog", locale).meta.title }] : []),
        ...(help.length ? [{ path: "/help", title: copyFor("help", locale).hub.title }] : []),
        ...(guides.length ? [{ description: hubs.guides.lead, path: "/guides", title: hubs.guides.meta.title }] : []),
        ...(compare.length
            ? [{ description: hubs.compare.lead, path: "/compare", title: hubs.compare.meta.title }]
            : []),
        ...(countries.length
            ? [{ description: countriesHub.lead, path: "/countries", title: countriesHub.meta.title }]
            : []),
        ...guides.map(({ lead, meta, slug }) => ({
            description: lead,
            path: `/guides/${slug}`,
            title: meta.title,
        })),
        ...countries.map(({ lead, meta_title, title, slug }) => ({
            description: lead,
            path: `/countries/${slug}`,
            title: meta_title ?? title,
        })),
        ...compare.map(({ meta_title, title, slug, summary }) => ({
            description: summary,
            path: `/compare/${slug}`,
            title: meta_title ?? title,
        })),
    ];
}

export async function publishedPages(locale: SiteLocale): Promise<SitePage[]> {
    const pages = await sitePages(locale);
    return pages.map((page) => ({ ...page, url: pageUrl(page.path, locale) }));
}

export async function agentSite(locale: SiteLocale): Promise<AgentSite> {
    const { faq } = copyFor("home", locale);
    const { answers } = copyFor("support", locale);
    return { answers: [...faq, ...answers], pages: await publishedPages(locale) };
}
