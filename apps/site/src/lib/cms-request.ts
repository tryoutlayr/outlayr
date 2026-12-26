import { AsyncLocalStorage } from "node:async_hooks";

import type { SiteLocale } from "@outlayr/shared/i18n";
import type { APIContext } from "astro";

export interface CmsRequest {
    comparisons?: ReadonlyMap<string, string>;
    context: Pick<APIContext, "request" | "url"> & { cache: Pick<APIContext["cache"], "enabled" | "set"> };
    /** Set on pages whose figures must not be served past their max age. */
    live?: boolean;
    paths: Map<SiteLocale, string>;
    rendered: boolean;
    uncached?: boolean;
}

export const cmsRequest = new AsyncLocalStorage<CmsRequest>();

// Publishing purges a page, so this only decides who waits for the render after the hour is up: nobody, for a week.
const STALE_FOR = 7 * 24 * 60 * 60;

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
        cache.set({ tags: hint.tags ?? [], maxAge, swr: request.live ? 0 : STALE_FOR });
    }
}

/** Makes visitors wait for a fresh render once this page expires, even if content read later adds cache hints. */
export function neverStale() {
    const request = cmsRequest.getStore();
    if (!request) {
        return;
    }
    request.live = true;
    // Any later set() would undo skipCache().
    if (request.context.cache.enabled && !request.uncached) {
        request.context.cache.set({ swr: 0 });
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
