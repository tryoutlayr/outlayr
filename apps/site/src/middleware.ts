import { isSiteLocale, localeFromParam } from "@outlayr/shared/i18n";
import { defineMiddleware, sequence } from "astro:middleware";

import { cmsRequest } from "@/lib/cms-request";
import { inLocale } from "@/lib/copy";
import { canonicalRedirect, isEmDash } from "@/server/canonical";
import { missingAsset, secureResponse } from "@/server/headers";

const secure = defineMiddleware(async (context, next) => {
    if (context.isPrerendered || isEmDash(context.url.pathname)) {
        return next();
    }
    const redirect = canonicalRedirect(context.request);
    if (redirect) {
        return secureResponse(redirect);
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
    return cmsRequest.run({ context, paths: new Map() }, () => inLocale(localeFromParam(first), next));
});

export const onRequest = sequence(secure, localize);
