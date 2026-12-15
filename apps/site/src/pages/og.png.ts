import { LANGUAGES, localeFromParam } from "@outlayr/shared/i18n";
import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";

import { ogImagePath, ogKicker, ogVersion } from "@/lib/og";
import { renderOgPng } from "@/server/og/card";
import { parseOgSearch } from "@/server/og/params";

export const prerender = false;

// The version in the URL changes with the text and the template, so a URL never changes meaning.
const IMMUTABLE = "public, max-age=31536000, s-maxage=31536000, immutable";
const SHORT = "public, max-age=300, s-maxage=300";
const rendering = new Map<string, Promise<Uint8Array<ArrayBuffer>>>();

// Crawlers can drop an og:image behind a redirect, so serve the static card in place.
async function inlineStaticCard(url: URL, path: string): Promise<Response> {
    const asset = await env.ASSETS.fetch(new URL(path, url));
    return new Response(asset.body, {
        headers: { "cache-control": SHORT, "content-type": "image/png" },
        status: asset.status,
    });
}

const ogImage: APIRoute = async ({ request, locals }) => {
    const url = new URL(request.url);
    const card = parseOgSearch(url.searchParams);
    if (!card) {
        return inlineStaticCard(url, LANGUAGES[localeFromParam(url.searchParams.get("locale") ?? undefined)].image);
    }
    const version = ogVersion(card);
    const canonical = ogImagePath(card);
    // Only the exact canonical query is immutable, so extra or reordered params can't mint more cache entries.
    // A missing or stale version points at whatever template is deployed, so that redirect must not outlive a bump.
    if (url.searchParams.get("v") !== version) {
        return new Response(null, { headers: { "cache-control": SHORT, location: canonical }, status: 302 });
    }
    if (`${url.pathname}?${url.searchParams.toString()}` !== canonical) {
        return new Response(null, { headers: { "cache-control": IMMUTABLE, location: canonical }, status: 308 });
    }
    const headers = { "cache-control": IMMUTABLE, "content-type": "image/png", etag: `"og-${version}"` };
    if (request.headers.get("if-none-match") === headers.etag) {
        return new Response(null, { headers, status: 304 });
    }
    if (request.method === "HEAD") {
        return new Response(null, { headers });
    }
    const key = new URL(canonical, url).href;
    const cached = await caches.default.match(key);
    if (cached) {
        return cached;
    }
    try {
        let pending = rendering.get(key);
        if (!pending) {
            pending = renderOgPng(card, ogKicker(card)).finally(() => rendering.delete(key));
            rendering.set(key, pending);
        }
        const response = new Response(await pending, { headers });
        locals.cfContext.waitUntil(caches.default.put(key, response.clone()));
        return response;
    } catch (error) {
        console.error("og.png render failed", error);
        return inlineStaticCard(url, LANGUAGES[card.locale].image);
    }
};

export const GET = ogImage;

export const HEAD = ogImage;
