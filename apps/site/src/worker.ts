import { handle } from "@astrojs/cloudflare/handler";

import { canonicalRedirect } from "./server/canonical";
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

export default {
    async fetch(request, env, context) {
        const url = new URL(request.url);
        // Astro strips a trailing slash before middleware, losing the single-hop redirect and POST status.
        if (url.pathname.endsWith("/") && url.pathname !== "/") {
            const redirect = canonicalRedirect(request);
            if (redirect) {
                return secureResponse(redirect);
            }
        }
        return negotiate(request, async (page) => {
            const file = !import.meta.env.DEV && (page.method === "GET" || page.method === "HEAD") && assetUrl(url);
            if (file) {
                const asset = await env.ASSETS.fetch(new Request(file, page));
                if (asset.status !== 404) {
                    return asset;
                }
            }
            return handle(page, env, context);
        });
    },
} satisfies ExportedHandler<Env>;
