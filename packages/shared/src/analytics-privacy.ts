import * as Predicate from "effect/Predicate";
import type * as Schema from "effect/Schema";
import type { CaptureResult, Properties } from "posthog-js";

import { dropNoiseExceptions } from "./exception-noise";

export type Surface = "app" | "site";

const PUBLIC_PAGE =
    /^\/(?:(?:de|es|fr|pt)(?:\/|$))?(?:(?:about|brand|delete-account|faq|open|pricing|privacy|support|terms|(?:blog|compare|countries|guides|help)(?:\/[\w-]+)?)\/?)?$/;
const PRIVATE_PATH =
    /^\/(?:(?:de|es|fr|pt)\/)?(?:api|auth|checkout|connect|i|join|login|photos|plaid|r|reset-password|verify)(?:\/|$)/i;
const PRIVATE_PARAM =
    /^(?:checkout|code|state|token|access_token|id_token|session_id|oauth_state_id|redirect_uri|redirect_url|callbackurl)$/i;

function sensitive(url: URL) {
    return PRIVATE_PATH.test(url.pathname) || [...url.searchParams.keys()].some((key) => PRIVATE_PARAM.test(key));
}

export function publicPage(surface: Surface, url: URL) {
    return (
        surface === "site" &&
        PUBLIC_PAGE.test(url.pathname) &&
        !/[=?&]/.test(url.hash) &&
        [...url.searchParams.keys()].every((key) => /^(?:utm_\w+|gclid|fbclid|ttclid)$/i.test(key))
    );
}

function pagePath(path: string) {
    if (PRIVATE_PATH.test(path) || /(?:\/|%2f)transaction-photos(?:\/|%2f)/i.test(path)) {
        return "/redacted";
    }
    return path.replace(/^(\/(?:accounts|budgets|debts|goals|installments|settings\/categories))\/.+/, "$1");
}

function parseUrl(value: string, base?: string) {
    try {
        return new URL(value, base);
    } catch {
        return null;
    }
}

export function safeUrl(value: string) {
    const url = parseUrl(value, "https://redacted.invalid");
    if (!url || !/^https?:$/.test(url.protocol)) {
        return "";
    }
    const path = url.hostname === "logos.tryoutlayr.com" ? "/redacted" : pagePath(url.pathname);
    return url.origin === "https://redacted.invalid" ? path : url.origin + path;
}

// PostHog repeats navigation properties in person updates, session attribution and nested web vitals.
function clean(key: string, value: Schema.Json): Schema.Json {
    if (Array.isArray(value)) {
        return value.map((item: Schema.Json) => clean(key, item));
    }
    if (Predicate.isObject(value)) {
        return cleanProperties(value);
    }
    if (!Predicate.isString(value)) {
        return value;
    }
    if (/referrer$/i.test(key)) {
        return parseUrl(value)?.origin ?? "$direct";
    }
    if (/(?:url|href|pathname|filename|abs_path)$/i.test(key)) {
        return safeUrl(value);
    }
    return value.replaceAll(/https?:\/\/[^\s"'<>]+/gi, safeUrl);
}

function cleanProperties(properties: Properties): Schema.JsonObject {
    return Object.fromEntries(
        Object.entries(properties)
            .filter(([key]) => !/title$/i.test(key))
            .map(([key, value]) => [key, clean(key, value)])
    );
}

export function protectEvent(
    event: CaptureResult | null,
    surface: Surface,
    url: URL,
    consented: boolean
): CaptureResult | null {
    if (!event || !dropNoiseExceptions(event)) {
        return null;
    }
    // Replay chunks may already be compressed. Prevent private recordings at the source and reject stale chunks.
    if (event.event === "$snapshot" && !(consented && publicPage(surface, url))) {
        return null;
    }
    if (event.event.startsWith("$") && event.event !== "$identify") {
        // Buffered vitals can arrive after the browser has navigated to a different route.
        const current: unknown = event.properties.$current_url;
        const source = Predicate.isString(current) ? parseUrl(current, url.origin) : null;
        if (sensitive(url) || (source && sensitive(source))) {
            return null;
        }
    }
    return {
        ...event,
        ...(event.$set && { $set: cleanProperties(event.$set) }),
        ...(event.$set_once && { $set_once: cleanProperties(event.$set_once) }),
        properties: event.event === "$snapshot" ? event.properties : cleanProperties(event.properties),
    };
}
