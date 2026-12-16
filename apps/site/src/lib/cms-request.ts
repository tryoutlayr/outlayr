import { AsyncLocalStorage } from "node:async_hooks";

import type { SiteLocale } from "@outlayr/shared/i18n";
import type { APIContext } from "astro";

export interface CmsRequest {
    comparisons?: ReadonlyMap<string, string>;
    context: APIContext;
    paths: Map<SiteLocale, string>;
    rendered: boolean;
    uncached?: boolean;
}

export const cmsRequest = new AsyncLocalStorage<CmsRequest>();

export function cacheContent(hint: { tags?: string[] }, maxAge = 3600) {
    const request = cmsRequest.getStore();
    if (!request || request.uncached) {
        return;
    }
    const { cache, url } = request.context;
    if (import.meta.env.DEV && request.rendered) {
        throw new Error(`Late CMS cache dependency on ${url.pathname}: ${hint.tags?.join(", ")}`);
    }
    if (cache.enabled && !url.searchParams.has("_preview")) {
        cache.set({ tags: hint.tags ?? [], maxAge });
    }
}

/** Keeps this response out of the edge cache, even if content read later in the render adds cache hints. */
export function skipCache() {
    const request = cmsRequest.getStore();
    if (!request) {
        return;
    }
    request.uncached = true;
    if (request.context.cache.enabled) {
        request.context.cache.set(false);
    }
}
