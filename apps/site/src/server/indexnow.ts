import { SITE_LOCALES } from "@outlayr/shared/i18n";
import { env } from "cloudflare:workers";
import * as Schema from "effect/Schema";
import { definePlugin } from "emdash";
import type { HookHandlers } from "emdash/plugin";

import { affectedCmsPaths } from "@/lib/cms-paths";

const KEY = "73ac72666b8b47f38a2f578b855f6840";
// Bing and api.indexnow.org answer 429 to Cloudflare's shared egress.
// Engines share IndexNow submissions, so sending to one is enough.
const ENDPOINT = "https://yandex.com/indexnow";
const isPage = Schema.is(Schema.Struct({ locale: Schema.Literals(SITE_LOCALES), slug: Schema.NonEmptyString }));

const ping: HookHandlers["content:afterPublish"] = async ({ collection, content }, ctx) => {
    const site = URL.parse(env.EMDASH_SITE_URL);
    if (site?.protocol !== "https:" || !isPage(content) || !ctx.http) {
        return;
    }
    const paths = affectedCmsPaths(collection, content.slug, content.locale);
    if (!paths.length) {
        return;
    }
    try {
        const response = await ctx.http.fetch(ENDPOINT, {
            method: "POST",
            headers: { "Content-Type": "application/json; charset=utf-8" },
            body: JSON.stringify({
                host: site.host,
                key: KEY,
                keyLocation: `${site.origin}/${KEY}.txt`,
                urlList: paths.map((path) => site.origin + path),
            }),
        });
        if (response.ok) {
            ctx.log.info("IndexNow accepted the request", { status: response.status, urls: paths });
        } else {
            ctx.log.warn("IndexNow rejected the request", { status: response.status });
        }
    } catch (error) {
        ctx.log.warn("IndexNow request failed", { error: String(error) });
    }
};

export function createPlugin() {
    return definePlugin({
        id: "indexnow",
        version: "1.0.0",
        capabilities: ["content:read", "network:request"],
        allowedHosts: ["yandex.com"],
        hooks: { "content:afterPublish": ping, "content:afterUnpublish": ping },
    });
}
