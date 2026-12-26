import { EmDashWorker } from "@emdash-cms/cloudflare/worker";
import { env } from "cloudflare:workers";

import { checkSiteRequest, isEmDash } from "./server/canonical";
import { linkPublishedPages, loadLinks } from "./server/cms-links";
import { secureResponse } from "./server/headers";
import { negotiate } from "./server/markdown";

function assetUrl(url: URL): URL | undefined {
    if (url.pathname === "/" || url.pathname.includes(".")) {
        return;
    }
    url.pathname += ".html";
    return url;
}

// CDN directives control the edge only. Browsers need their own policy even on a CDN no-store response.
function sharedOnlyByChoice(response: Response): Response {
    if (response.headers.has("cache-control")) {
        return response;
    }
    const result = new Response(response.body, response);
    result.headers.set("cache-control", "private, no-store");
    return result;
}

// Preserve EmDash's configured public origin, which can differ from the request origin behind a proxy.
function scopeChallenge(response: Response): Response {
    const challenge = response.headers.get("www-authenticate");
    if (response.status !== 401 || !challenge) {
        return response;
    }
    const result = new Response(response.body, response);
    result.headers.set(
        "www-authenticate",
        challenge.replace(/(resource_metadata="[^"]*\/\.well-known\/oauth-protected-resource)"/u, '$1/_emdash/api/mcp"')
    );
    return result;
}

export default class SiteWorker extends EmDashWorker {
    override async fetch(request: Request): Promise<Response> {
        const url = new URL(request.url);
        if (url.pathname === "/_emdash/api/mcp" || url.pathname === "/_emdash/api/mcp/") {
            return scopeChallenge(await super.fetch(request));
        }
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
            const response = checkSiteRequest(request);
            if (response) {
                response.headers.set("Cloudflare-CDN-Cache-Control", "no-store");
                return secureResponse(response);
            }
        }
        return negotiate(request, async (page) => {
            // The rewriter needs these after the render, so a cold isolate reads them alongside it.
            if (page.method === "GET" && !url.pathname.includes(".")) {
                void loadLinks();
            }
            const file = !import.meta.env.DEV && (page.method === "GET" || page.method === "HEAD") && assetUrl(url);
            if (file) {
                const asset = await env.ASSETS.fetch(new Request(file, { headers: page.headers, method: page.method }));
                if (asset.status !== 404) {
                    return linkPublishedPages(asset);
                }
            }
            return linkPublishedPages(await super.fetch(page));
        });
    }
}
