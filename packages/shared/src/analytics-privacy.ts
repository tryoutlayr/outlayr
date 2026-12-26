import * as Predicate from "effect/Predicate";
import type * as Schema from "effect/Schema";
import type { CaptureResult, Properties } from "posthog-js";

import { dropNoiseExceptions } from "./exception-noise";
import { pathWithoutLocale } from "./i18n";

export type Surface = "app" | "site";

export const LEGACY_CONSENT = "__ph_opt_in_out_";

/** What Allow on the cookie banner covers on top of PostHog's own record. */
export const BANNER_GRANTS = {
    ads: "outlayr.adsAllowed",
    affiliate: "outlayr.affiliateAllowed",
    replay: "outlayr.replayAllowed",
} as const;

/** Countries where nothing is stored until the visitor answers the cookie banner. */
export const ASK_FIRST = new Set([
    "AT",
    "AX",
    "BE",
    "BG",
    "CY",
    "CZ",
    "DE",
    "DK",
    "EE",
    "ES",
    "FI",
    "FR",
    "GB",
    "GF",
    "GP",
    "GR",
    "HR",
    "HU",
    "IE",
    "IS",
    "IT",
    "LI",
    "LT",
    "LU",
    "LV",
    "MF",
    "MQ",
    "MT",
    "NL",
    "NO",
    "PL",
    "PT",
    "RE",
    "RO",
    "SE",
    "SI",
    "SK",
    "T1",
    "XX",
    "YT",
]);

// Carry withdrawals into the current project without letting an older tab grant consent for it.
// A fresh explicit grant can supersede a refusal already seen, even if the old client is never opened again.
export function syncRefusals(storage: Storage, key: string, explicitGrant = false) {
    const seen = `outlayr.refusals.${key}`;
    const refusals: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
        const name = storage.key(i);
        if (!name?.startsWith(LEGACY_CONSENT) || name === key) {
            continue;
        }
        const value = storage.getItem(name);
        if (value !== "0" && value !== "false") {
            continue;
        }
        // Older SDKs have no withdrawal timestamp. Both values mean denied, but a new refusal writes "0".
        if (explicitGrant && value === "0") {
            storage.setItem(name, "false");
        }
        refusals.push(`${name}:${storage.getItem(name)}:${storage.getItem(`${name}_out_at`) ?? ""}`);
    }
    if (refusals.length === 0) {
        storage.removeItem(seen);
        return;
    }
    const fingerprint = JSON.stringify(refusals.toSorted());
    if (explicitGrant) {
        storage.setItem(seen, fingerprint);
    } else if (storage.getItem(seen) !== fingerprint) {
        storage.setItem(key, "0");
    }
}

const PUBLIC_PAGE =
    /^\/(?:(?:about|brand|delete-account|faq|get|open|pricing|privacy|support|terms|(?:blog|compare|countries|guides|help)(?:\/[\w-]+)?)\/?)?$/;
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
