import * as Predicate from "effect/Predicate";
import type * as Schema from "effect/Schema";
import type { CaptureResult, Properties } from "posthog-js";

import { dropNoiseExceptions } from "./exception-noise";
import { pathWithoutLocale } from "./i18n";

export type Surface = "app" | "site";

const LEGACY_CONSENT = "__ph_opt_in_out_";

// Pin the key, not a copy of the choice. An older open tab can still change the same value.
export function consentStorageKey(storage: Storage, token: string, surface: Surface) {
    const binding = `outlayr.posthog.consentKey.${surface}`;
    const saved = storage.getItem(binding);
    if (saved?.startsWith(LEGACY_CONSENT)) {
        return saved;
    }
    let key = LEGACY_CONSENT + token;
    // A visitor may have skipped straight to the new region. Never import a different token's grant.
    if (storage.getItem(key) === null) {
        for (let i = 0; i < storage.length; i += 1) {
            const name = storage.key(i);
            if (name?.startsWith(LEGACY_CONSENT) && storage.getItem(name) === "0") {
                key = name;
                break;
            }
        }
    }
    storage.setItem(binding, key);
    return key;
}

const PUBLIC_PAGE =
    /^\/(?:(?:about|brand|delete-account|faq|open|pricing|privacy|support|terms|(?:blog|compare|countries|guides|help)(?:\/[\w-]+)?)\/?)?$/;
const PRIVATE_PATH = /^\/(?:api|auth|checkout|connect|i|join|login|photos|plaid|r|reset-password|verify)(?:\/|$)/i;
const PRIVATE_PARAM =
    /^(?:checkout|code|state|token|access_token|id_token|session_id|oauth_state_id|redirect_uri|redirect_url|callbackurl)$/i;

function sensitive(url: URL) {
    return (
        PRIVATE_PATH.test(pathWithoutLocale(url.pathname)) ||
        [...url.searchParams.keys()].some((key) => PRIVATE_PARAM.test(key))
    );
}

export function publicPage(surface: Surface, url: URL) {
    return (
        surface === "site" &&
        PUBLIC_PAGE.test(pathWithoutLocale(url.pathname)) &&
        !/[=?&]/.test(url.hash) &&
        [...url.searchParams.keys()].every((key) => /^(?:utm_\w+|gclid|fbclid|ttclid)$/i.test(key))
    );
}

function pagePath(path: string) {
    const normalized = pathWithoutLocale(path);
    if (PRIVATE_PATH.test(normalized) || /(?:\/|%2f)transaction-photos(?:\/|%2f)/i.test(path)) {
        return "/redacted";
    }
    const redacted = normalized.replace(
        /^(\/(?:accounts|budgets|debts|goals|installments|settings\/categories))\/.+/,
        "$1"
    );
    return redacted === normalized ? path : redacted;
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
            .filter(([key]) => !/title$|^\$mcp_(?:error_message|intent|intent_source)$/i.test(key))
            .map(([key, value]) => [key, clean(key, value)])
    );
}

export function protectEvent(
    event: CaptureResult | null,
    surface: Surface,
    url: URL,
    consented: boolean
): CaptureResult | null {
    if (!event || event.properties.$exception_source === "mcp.tool_call" || !dropNoiseExceptions(event)) {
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
