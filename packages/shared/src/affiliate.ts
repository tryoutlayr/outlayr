import { chooseConsent, readConsent, subscribeConsent } from "./analytics";
import { BANNER_GRANTS } from "./analytics-privacy";
import { referralParams } from "./referral";

const TAG = "https://go.klibon.com/klibon.js?p=a21d5513-b178-4d5d-a6e1-87964170375f";
// The landing page is tryoutlayr.com and signup happens on app.tryoutlayr.com.
const COOKIE_DOMAIN = ".tryoutlayr.com";
// PostHog reports the automatic opt-in outside ASK_FIRST, and the analytics setting, as "granted" too.
const ALLOWED_KEY = BANNER_GRANTS.affiliate;
const SIGNUP_WAIT_MS = 2000;

declare global {
    interface Window {
        Klibon?: { signup: (email: string) => void };
    }
}

// Blocked storage still honors a click for this page, but nothing carries it further.
let allowedThisPageOnly = false;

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

function readStoredAllowed() {
    try {
        return localStorage.getItem(ALLOWED_KEY) === "true";
    } catch {
        return false;
    }
}

function allowed() {
    return readConsent() === "granted" && (allowedThisPageOnly || readStoredAllowed());
}

function findTag() {
    return document.querySelector<HTMLScriptElement>(`script[src="${TAG}"]`);
}

// Klibon's own loader rule: a referral in the URL, or a code kept from an earlier visit.
function referred() {
    return referralParams().size > 0 || document.cookie.split("; ").some((cookie) => cookie.startsWith("_klb="));
}

function forgetReferral() {
    // Safari before 18.4 has no Cookie Store.
    // oxlint-disable-next-line unicorn/no-document-cookie
    document.cookie = `_klb=; max-age=0; path=/; domain=${COOKIE_DOMAIN}`;
}

function applyConsent() {
    if (readConsent() === "denied") {
        allowedThisPageOnly = false;
        storeAllowed(false);
        forgetReferral();
        return;
    }
    if (!allowed() || findTag() || !referred()) {
        return;
    }
    const script = document.createElement("script");
    script.async = true;
    script.src = TAG;
    script.dataset.cookieDomain = COOKIE_DOMAIN;
    // The visitor may decline here or in another tab while the tag downloads, and it writes its cookie when it runs.
    script.addEventListener("load", () => {
        if (!allowed()) {
            forgetReferral();
        }
    });
    document.head.append(script);
}

/** The cookie banner's answer, the only one that covers the affiliate tag as well as analytics. */
export function chooseCookies(granted: boolean) {
    allowedThisPageOnly = granted && !storeAllowed(granted);
    chooseConsent(granted);
}

/** Shows the cookie banner to a visitor who hasn't chosen, or one an affiliate sent who never clicked Allow. */
export function askForConsent() {
    const consent = readConsent();
    return consent === "pending" || (consent === "granted" && !allowed() && referred());
}

/** Klibon's affiliate tag loads only for a visitor an affiliate sent, after they click Allow on the banner. */
export function startAffiliateTag() {
    applyConsent();
    return subscribeConsent(applyConsent);
}

/** Resolves once the signup is sent, or after a short wait, so the caller can navigate without dropping it. */
export function reportAffiliateSignup(email: string) {
    const report = () => {
        if (allowed()) {
            window.Klibon?.signup(email);
        }
    };
    const tag = findTag();
    if (window.Klibon || !tag) {
        report();
        return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, SIGNUP_WAIT_MS);
        const settle = () => {
            clearTimeout(timer);
            resolve();
        };
        tag.addEventListener("error", settle, { once: true });
        tag.addEventListener(
            "load",
            () => {
                try {
                    report();
                } finally {
                    settle();
                }
            },
            { once: true }
        );
    });
}
