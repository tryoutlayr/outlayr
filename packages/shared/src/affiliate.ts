import { readAllowed, readConsent, subscribeConsent } from "./analytics";

const TAG = "https://go.klibon.com/klibon.js?p=a21d5513-b178-4d5d-a6e1-87964170375f";
// The landing page is tryoutlayr.com and signup happens on app.tryoutlayr.com.
const COOKIE_DOMAIN = ".tryoutlayr.com";
const CODE = /^[A-Za-z0-9_-]{1,64}$/u;
const SIGNUP_WAIT_MS = 2000;

declare global {
    interface Window {
        Klibon?: { signup: (email: string) => void };
    }
}

function findTag() {
    return document.querySelector<HTMLScriptElement>(`script[src="${TAG}"]`);
}

/** The query params that mark an affiliate visit: Klibon's `via` code, or Uneed's featured placement. */
export function referralParams() {
    const params = new URLSearchParams(location.search);
    const kept = new URLSearchParams();
    const via = params.get("via");
    if (via !== null && CODE.test(via)) {
        kept.set("via", via);
    } else if (params.get("ref") === "uneed.best" && params.get("utm_campaign") === "uneed-picks") {
        kept.set("ref", "uneed.best");
        kept.set("utm_campaign", "uneed-picks");
    }
    return kept;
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
        forgetReferral();
        // A tag still downloading when the visitor declined writes its cookie once it runs.
        findTag()?.addEventListener("load", forgetReferral, { once: true });
        return;
    }
    if (!readAllowed() || findTag() || !referred()) {
        return;
    }
    const script = document.createElement("script");
    script.async = true;
    script.src = TAG;
    script.dataset.cookieDomain = COOKIE_DOMAIN;
    document.head.append(script);
}

/** Shows the cookie banner to a visitor who hasn't chosen, or one an affiliate sent who never clicked Allow. */
export function askForConsent() {
    const consent = readConsent();
    return consent === "pending" || (consent === "granted" && !readAllowed() && referred());
}

/** Klibon's affiliate tag loads only for a visitor an affiliate sent, after they click Allow. */
export function startAffiliateTag() {
    applyConsent();
    return subscribeConsent(applyConsent);
}

/** Resolves once the signup is sent, or after a short wait, so the caller can navigate without dropping it. */
export function reportAffiliateSignup(email: string) {
    const report = () => {
        if (readAllowed()) {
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
