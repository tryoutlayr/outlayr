import { EmDashWorker } from "@emdash-cms/cloudflare/worker";
import { env } from "cloudflare:workers";

import { canonicalRedirect, isEmDash } from "./server/canonical";
import { secureResponse } from "./server/headers";
import { negotiate } from "./server/markdown";

function assetUrl(url: URL): URL | undefined {
    if (url.pathname.endsWith("/blog/rss.xml")) {
        return url;
    }
    if (url.pathname === "/" || url.pathname.includes(".")) {
        return;
    }
    url.pathname += ".html";
    return url;
}

export default class SiteWorker extends EmDashWorker {
    override async fetch(request: Request): Promise<Response> {
        const url = new URL(request.url);
        if (isEmDash(url.pathname) || url.pathname === "/_image") {
            return super.fetch(request);
        }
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
