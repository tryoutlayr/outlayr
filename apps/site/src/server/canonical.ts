import {
    DEFAULT_LOCALE,
    SITE_LOCALES,
    isPublished,
    isSiteLocale,
    pathWithoutLocale,
    servedPath,
} from "@outlayr/shared/i18n";
import { APP_URL } from "@outlayr/shared/urls";

import { isCmsPath, localeFallback } from "@/lib/cms-paths";

import { downloadResponse } from "./download";

// A path starting with two slashes would redirect to another host.
const REPEATED_SLASHES = /\/{2,}/gu;
const TRAILING_SLASH = /(.)\/+$/u;
// Astro also answers /index.html and /es.html with the page itself, a duplicate under another URL.
const PAGE_FILE = /(?:\/index)?\.html$|\/index$/u;
const APP_PAGE = /^\/(?:app(?:\/|$)|login$|connect$)/u;
const APP_PREFIX = /^\/app/u;
const DEFAULT_PREFIX = new RegExp(`^/${DEFAULT_LOCALE}(?=/|$)`, "u");
const DOWNLOAD = new RegExp(`^(?:/(?<locale>${SITE_LOCALES.join("|")}))?/download$`, "u");
const SAFE_METHODS: ReadonlySet<string> = new Set(["GET", "HEAD"]);
// EmDash checks its own routes and exempts OAuth clients from form-origin checks.
const FORM_TYPE = /^(?:application\/x-www-form-urlencoded|multipart\/form-data|text\/plain)\s*(?:;|$)/iu;

const MOVED_PATHS = new Map([
    ["/policy", "/privacy"],
    ["/es/guides/expense-tracker-venezuela", "/es/countries/venezuela"],
    ["/guides/expense-tracker-venezuela", "/countries/venezuela"],
]);

function redirect(location: string, status: 301 | 308): Response {
    return new Response(null, { headers: { location }, status });
}

// A page asked for under a language it isn't published in moves to the page that language's readers get.
function publishedPath(path: string): string {
    const [, prefix] = path.split("/");
    if (!isSiteLocale(prefix) || prefix === DEFAULT_LOCALE) {
        return path;
    }
    const bare = pathWithoutLocale(path);
    return isCmsPath(bare) || bare.startsWith("/fragments/") || isPublished(bare, prefix)
        ? path
        : servedPath(bare, prefix);
}

function canonicalPath(pathname: string): string {
    const lower =
        pathname.toLowerCase().replaceAll(REPEATED_SLASHES, "/").replace(TRAILING_SLASH, "$1").replace(PAGE_FILE, "") ||
        "/";
    // English has no prefix, so /en/... moves to where the English page lives, endpoints included.
    const unprefixed = DEFAULT_PREFIX.test(lower) ? lower.replace(DEFAULT_PREFIX, "") || "/" : lower;
    return MOVED_PATHS.get(unprefixed) ?? unprefixed;
}

export function isEmDash(pathname: string) {
    return pathname === "/_emdash" || pathname.startsWith("/_emdash/");
}

// The Worker handles trailing slashes before Astro middleware can see them.
export function checkSiteRequest(request: Request): Response | null {
    const url = new URL(request.url);
    if (isEmDash(url.pathname)) {
        return null;
    }
    const isSafe = SAFE_METHODS.has(request.method);
    if (
        !isSafe &&
        FORM_TYPE.test(request.headers.get("content-type") ?? "") &&
        request.headers.get("origin") !== url.origin
    ) {
        return new Response(null, { status: 403 });
    }
    if (APP_PAGE.test(url.pathname)) {
        return redirect(`${APP_URL}${url.pathname.replace(APP_PREFIX, "") || "/"}${url.search}`, 301);
    }
    const path = canonicalPath(url.pathname);
    const published = DOWNLOAD.test(path) ? path : publishedPath(path);
    if (published !== path) {
        return localeFallback(request.method, published + url.search);
    }
    if (path === url.pathname) {
        return null;
    }
    // /download only redirects, so moving /download/ there first would cost a second hop.
    const download = isSafe ? DOWNLOAD.exec(path) : null;
    if (download) {
        return downloadResponse(request, download.groups?.locale);
    }
    // A 301 turns a POST (/en/a2a, /en/mcp) into a GET; 308 keeps the method and body.
    return redirect(`${path}${url.search}`, isSafe ? 301 : 308);
}
