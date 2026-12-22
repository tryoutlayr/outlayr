import { APP_STORE_URL, PLAY_STORE_URL } from "@outlayr/shared/urls";

import { campaignParams } from "./campaign";

const IOS = /\b(?:iPhone|iPad|iPod)\b/u;
const ANDROID = /\bAndroid\b/u;
const MAC = /\bMacintosh\b/u;

export const GET_APP_ID = "get-app";

export function storePlatform(userAgent: string): "android" | "ios" | null {
    if (IOS.test(userAgent)) {
        return "ios";
    }
    return ANDROID.test(userAgent) ? "android" : null;
}

export function opensStore(userAgent: string): boolean {
    return storePlatform(userAgent) !== null;
}

export function isIpadAsMac(userAgent: string, touchPoints: number): boolean {
    return MAC.test(userAgent) && touchPoints > 1;
}

/** Play hands the referrer to its acquisition reports, so installs count per campaign. */
export function playStoreUrl(search: URLSearchParams): string {
    const url = new URL(PLAY_STORE_URL);
    const campaign = campaignParams(search);
    if (campaign.size > 0) {
        url.searchParams.set("referrer", campaign.toString());
    }
    return url.toString();
}

// Team provider token from App Store Connect's campaign link generator; ct is capped at 40 characters.
const APP_STORE_PROVIDER = "127956703";
const CAMPAIGN_TOKEN_MAX = 40;

/** App Analytics counts installs per ct, so an ad's name (or campaign) becomes the campaign token. */
export function appStoreUrl(search: URLSearchParams): string {
    const campaign = campaignParams(search);
    const token = campaign.get("utm_content") ?? campaign.get("utm_campaign");
    if (!token) {
        return APP_STORE_URL;
    }
    const url = new URL(APP_STORE_URL);
    url.searchParams.set("pt", APP_STORE_PROVIDER);
    url.searchParams.set("ct", token.slice(0, CAMPAIGN_TOKEN_MAX));
    url.searchParams.set("mt", "8");
    return url.toString();
}

export function downloadTarget(userAgent: string, search: URLSearchParams, home: string): string {
    if (IOS.test(userAgent)) {
        return appStoreUrl(search);
    }
    if (ANDROID.test(userAgent)) {
        return playStoreUrl(search);
    }
    const query = search.toString();
    return `${home}${query === "" ? "" : `?${query}`}#${GET_APP_ID}`;
}
