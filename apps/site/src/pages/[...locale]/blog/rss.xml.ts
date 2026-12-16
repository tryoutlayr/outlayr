import { LANGUAGES, localeFromParam, pageUrl } from "@outlayr/shared/i18n";
import type { SiteLocale } from "@outlayr/shared/i18n";
import type { APIRoute } from "astro";
import { experimental_AstroContainer as AstroContainer } from "astro/container";

import Body from "@/components/mdx/body.astro";
import { copyFor } from "@/lib/copy";
import { postDay, postsIn } from "@/lib/posts";
import { RSS_HEADERS } from "@/server/headers";

const XML_SPECIAL = /[&<>"]/gu;
const XML_ENTITIES = new Map([
    ['"', "&quot;"],
    ["&", "&amp;"],
    ["<", "&lt;"],
    [">", "&gt;"],
]);

function escapeXml(text: string): string {
    return text.replaceAll(XML_SPECIAL, (char) => XML_ENTITIES.get(char) ?? char);
}

function cdata(html: string): string {
    return `<![CDATA[${html.replaceAll("]]>", "]]]]><![CDATA[>")}]]>`;
}

async function feed(locale: SiteLocale): Promise<string> {
    const blog = copyFor("blog", locale);
    const self = pageUrl("/blog/rss.xml", locale);
    const posts = await postsIn(locale);
    const renderer = await AstroContainer.create();
    const items = await Promise.all(
        posts.map(async (post) => {
            const url = pageUrl(`/blog/${post.slug}`, locale);
            return [
                "<item>",
                `<title>${escapeXml(post.title)}</title>`,
                `<link>${url}</link>`,
                `<guid isPermaLink="true">${url}</guid>`,
                `<pubDate>${postDay(post.published ?? post.date).toUTCString()}</pubDate>`,
                `<description>${escapeXml(post.lead)}</description>`,
                `<content:encoded>${cdata(await renderer.renderToString(Body, { props: { body: post.body, feed: true } }))}</content:encoded>`,
                "</item>",
            ].join("");
        })
    );
    return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/">',
        "<channel>",
        `<title>${escapeXml(blog.title)} · Outlayr</title>`,
        `<link>${pageUrl("/blog", locale)}</link>`,
        `<description>${escapeXml(blog.lead)}</description>`,
        `<language>${LANGUAGES[locale].lang}</language>`,
        `<atom:link href="${self}" rel="self" type="application/rss+xml"/>`,
        ...items,
        "</channel>",
        "</rss>",
    ].join("\n");
}

export const prerender = false;

export const GET: APIRoute = async ({ params }) =>
    new Response(await feed(localeFromParam(params.locale)), { headers: RSS_HEADERS });
