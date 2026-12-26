import { readConsent, subscribeConsent } from "@outlayr/shared/analytics";
import { BANNER_GRANTS, publicPage } from "@outlayr/shared/analytics-privacy";

import { storePlatform } from "./download";

const PIXEL_ID = "1183266440850167";
const PIXEL_SRC = "https://connect.facebook.net/en_US/fbevents.js";
const ALLOWED_KEY = BANNER_GRANTS.ads;
const COOKIE_DOMAIN = ".tryoutlayr.com";
const PIXEL_COOKIES = ["_fbp", "_fbc"] as const;

interface Fbq {
    (...args: unknown[]): void;
    callMethod?: (...args: unknown[]) => void;
    disablePushState?: boolean;
    loaded?: boolean;
    push?: Fbq;
    queue: unknown[][];
    version?: string;
}

declare global {
    interface Window {
        _fbq?: Fbq;
        fbq?: Fbq;
    }
}

let requested = false;
let loaded = false;
let initialized = false;
let earlyLead: "android" | "ios" | null = null;
let pageChoice: boolean | null = null;

function readStoredAllowed() {
    try {
        return localStorage.getItem(ALLOWED_KEY) === "true";
    } catch {
        return false;
    }
}

function storeAllowed(granted: boolean) {
    try {
        if (granted) {
            localStorage.setItem(ALLOWED_KEY, "true");
        } else {
            localStorage.removeItem(ALLOWED_KEY);
        }
        return true;
    } catch {
        return false;
    }
}

/**
 * One banner answer covers analytics, affiliates and ads,
 * so its ads write lands before consent notifies subscribers.
 */
export function chooseAds(granted: boolean) {
    const stored = storeAllowed(granted);
    pageChoice = stored ? null : granted;
}

function gpcOn() {
    return "globalPrivacyControl" in navigator && navigator.globalPrivacyControl === true;
}

// Facebook adds fbclid to organic links too, so only our ads' own utm_source counts as an ad visit.
function fromMetaAd() {
    if (new URL(location.href).searchParams.get("utm_source")?.trim().toLowerCase() === "meta") {
        return true;
    }
    return document.cookie.split("; ").some((cookie) => cookie.startsWith("_fbc="));
}

// The pixel reports document.referrer, and a same-origin one carries the full path of a shared report or invite.
function cameFromPrivatePage() {
    const { referrer } = document;
    return referrer.startsWith(`${location.origin}/`) && !publicPage("site", new URL(referrer));
}

function eligible() {
    return (
        import.meta.env.PROD &&
        publicPage("site", new URL(location.href)) &&
        !cameFromPrivatePage() &&
        fromMetaAd() &&
        !gpcOn()
    );
}

function allowed() {
    return eligible() && readConsent() === "granted" && readStoredAllowed();
}

/** The extra banner case: a Meta visitor with consent who has not refused and has no ad opt-in stored. */
export function askForAdsConsent() {
    if (pageChoice !== null || !eligible()) {
        return false;
    }
    if (readConsent() === "denied" || readStoredAllowed()) {
        return false;
    }
    return true;
}

function ensureFbq(): Fbq {
    if (window.fbq) {
        return window.fbq;
    }
    const queue: unknown[][] = [];
    const fbq: Fbq = Object.assign(
        (...args: unknown[]) => {
            if (fbq.callMethod) {
                fbq.callMethod(...args);
            } else {
                fbq.queue.push(args);
            }
        },
        { loaded: true, queue, version: "2.0" }
    );
    fbq.push = fbq;
    window.fbq = fbq;
    window._fbq = fbq;
    return fbq;
}

// Nothing is queued before the script loads: another tab can withdraw consent while it downloads.
function startEvents() {
    if (!loaded || !allowed()) {
        return;
    }
    const fbq = ensureFbq();
    fbq("consent", "grant");
    if (!initialized) {
        initialized = true;
        fbq("set", "autoConfig", false, PIXEL_ID);
        fbq("init", PIXEL_ID);
        fbq("track", "PageView");
    }
    if (earlyLead) {
        fbq("track", "Lead", { content_name: earlyLead });
        earlyLead = null;
    }
}

function requestPixel() {
    if (requested) {
        return;
    }
    requested = true;
    ensureFbq().disablePushState = true;
    const script = document.createElement("script");
    script.async = true;
    script.src = PIXEL_SRC;
    script.addEventListener("load", () => {
        loaded = true;
        startEvents();
    });
    document.head.append(script);
}

function expirePixelCookies() {
    const domains = [COOKIE_DOMAIN, location.hostname];
    for (const name of PIXEL_COOKIES) {
        for (const domain of domains) {
            // oxlint-disable-next-line unicorn/no-document-cookie -- Meta's Pixel cookies are cleared with document.cookie
            document.cookie = `${name}=; max-age=0; path=/; domain=${domain}`;
        }
    }
}

function refuse() {
    storeAllowed(false);
    expirePixelCookies();
    earlyLead = null;
    if (initialized) {
        window.fbq?.("consent", "revoke");
    }
}

function applyConsent() {
    if (readConsent() === "denied") {
        refuse();
        return;
    }
    if (allowed()) {
        requestPixel();
        startEvents();
    }
}

function trackLead(platform: "android" | "ios") {
    if (!requested || !allowed()) {
        return;
    }
    earlyLead = platform;
    startEvents();
}

function onStoreClick(event: MouseEvent) {
    const { target } = event;
    if (!(target instanceof Element)) {
        return;
    }
    const badge = target.closest<HTMLElement>(
        '[data-track="google_play_badge_clicked"], [data-track="app_store_badge_clicked"]'
    );
    if (badge) {
        trackLead(badge.dataset.track === "google_play_badge_clicked" ? "android" : "ios");
        return;
    }
    const getApp = target.closest<HTMLElement>("[data-get-app]");
    if (!getApp) {
        return;
    }
    const platform = storePlatform(navigator.userAgent);
    if (platform) {
        trackLead(platform);
    }
}

export function startMetaPixel() {
    applyConsent();
    subscribeConsent(applyConsent);
    document.addEventListener("click", onStoreClick);
}
