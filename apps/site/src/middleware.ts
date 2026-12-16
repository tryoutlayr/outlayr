import { isSiteLocale, localeFromParam } from "@outlayr/shared/i18n";
import { defineMiddleware, sequence } from "astro:middleware";

import { cmsRequest } from "@/lib/cms-request";
import type { CmsRequest } from "@/lib/cms-request";
import { inLocale } from "@/lib/copy";
import { checkSiteRequest, isEmDash } from "@/server/canonical";
import { missingAsset, secureResponse } from "@/server/headers";

const secure = defineMiddleware(async (context, next) => {
    if (context.isPrerendered || isEmDash(context.url.pathname)) {
        return next();
    }
    const response = checkSiteRequest(context.request);
    if (response) {
        return secureResponse(response);
    }
    if (!import.meta.env.DEV && missingAsset(context.url.pathname)) {
        return secureResponse(new Response(null, { headers: { "cache-control": "no-store" }, status: 404 }));
    }
    return secureResponse(await next());
});

// The URL alone decides the language: no cookie, no Accept-Language.
const localize = defineMiddleware((context, next) => {
    const [, first = ""] = context.url.pathname.replace(/\.html$/u, "").split("/");
    const { locale } = context.params;
    // [...locale] also matches paths that start with something else.
    if (locale !== undefined && !isSiteLocale(locale)) {
        return new Response(null, { status: 404 });
    }
    const state: CmsRequest = { context, paths: new Map(), rendered: false };
    return cmsRequest.run(state, async () => {
        const response = await inLocale(localeFromParam(first), next);
        state.rendered = true;
        return response;
    });
});

export const onRequest = sequence(secure, localize);
