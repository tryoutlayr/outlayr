import { EmDashWorker } from "@emdash-cms/cloudflare/worker";
import { env } from "cloudflare:workers";

import { canonicalRedirect, isEmDash } from "./server/canonical";
import { secureResponse } from "./server/headers";
import { negotiate } from "./server/markdown";

function assetUrl(url: URL): URL | undefined {
    if (url.pathname === "/" || url.pathname.includes(".")) {
        return;
    }
    url.pathname += ".html";
    return url;
}

// Workers Cache stores a response without Cache-Control for hours, so the site's own responses opt in explicitly.
function sharedOnlyByChoice(response: Response): Response {
    if (response.headers.has("cache-control") || response.headers.has("cloudflare-cdn-cache-control")) {
        return response;
    }
    const result = new Response(response.body, response);
    result.headers.set("cache-control", "private, no-store");
    return result;
}

export default class SiteWorker extends EmDashWorker {
    override async fetch(request: Request): Promise<Response> {
        const url = new URL(request.url);
        if (isEmDash(url.pathname) || url.pathname === "/_image") {
            return super.fetch(request);
        }
        if (url.searchParams.has("_preview")) {
            const response = secureResponse(await super.fetch(request));
            response.headers.set("cache-control", "private, no-store");
            response.headers.set("cloudflare-cdn-cache-control", "no-store");
            return response;
        }
        return sharedOnlyByChoice(await this.site(request, url));
    }

    private async site(request: Request, url: URL): Promise<Response> {
        // Astro strips a trailing slash before middleware, losing the single-hop redirect and POST status.
        if (url.pathname.endsWith("/") && url.pathname !== "/") {
            const redirect = canonicalRedirect(request);
            if (redirect) {
                redirect.headers.set("Cloudflare-CDN-Cache-Control", "no-store");
                return secureResponse(redirect);
            }
        }
        return negotiate(request, async (page) => {
            const file = !import.meta.env.DEV && (page.method === "GET" || page.method === "HEAD") && assetUrl(url);
            if (file) {
                const asset = await env.ASSETS.fetch(new Request(file, { headers: page.headers, method: page.method }));
                if (asset.status !== 404) {
                    return asset;
                }
            }
            return super.fetch(page);
        });
    }
}
