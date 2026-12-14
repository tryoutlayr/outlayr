import { pathWithoutLocale } from "@outlayr/shared/i18n";
import { APP_URL } from "@outlayr/shared/urls";

const CAMPAIGN_KEYS = ["utm_campaign", "utm_content", "utm_medium", "utm_source", "utm_term"] as const;
const CAMPAIGN_TAG_MAX = 100;

export function campaignParams(search: URLSearchParams): URLSearchParams {
    const kept = new URLSearchParams();
    for (const key of CAMPAIGN_KEYS) {
        const value = search.get(key)?.trim();
        if (value !== undefined && value.length > 0 && value.length <= CAMPAIGN_TAG_MAX) {
            kept.set(key, value);
        }
    }
    return kept;
}

export function campaignUrl(
    url: URL,
    origin: string,
    campaign: URLSearchParams,
    { getApp, webCheckout }: DOMStringMap = {}
): string | null {
    const path = pathWithoutLocale(url.pathname);
    const local = url.origin === origin && (path === "/pricing" || path === "/download" || url.hash === "#pricing");
    const checkout = webCheckout !== undefined && url.origin === APP_URL && url.pathname === "/pro";
    if (!local && !checkout) {
        return null;
    }
    if (getApp !== undefined && path === "/download") {
        url.search = campaign.toString();
    } else {
        for (const [key, value] of campaign) {
            url.searchParams.set(key, value);
        }
    }
    return url.href;
}
