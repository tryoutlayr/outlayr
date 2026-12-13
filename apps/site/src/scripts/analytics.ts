import { askForConsent, referralParams, startAffiliateTag } from "@outlayr/shared/affiliate";
import { chooseConsent, readConsent, startAnalytics, subscribeConsent } from "@outlayr/shared/analytics";
import * as Effect from "effect/Effect";

import { ENV } from "@/env";

const TOKEN = import.meta.env.PROD ? ENV.VITE_PUBLIC_POSTHOG_PROJECT_TOKEN : undefined;

function visitorCountry() {
    const [navigation] = performance.getEntriesByType("navigation");
    return navigation instanceof PerformanceNavigationTiming
        ? (navigation.serverTiming.find(({ name }) => name === "geo")?.description ?? null)
        : null;
}

const banner = document.querySelector<HTMLElement>('[data-consent="banner"]');
const choice = document.querySelector<HTMLElement>('[data-consent="switch"]');
const select = choice?.querySelector("select");

function showConsent() {
    const consent = readConsent();
    if (banner) {
        banner.hidden = !askForConsent();
    }
    if (choice && select) {
        choice.hidden = consent === null;
        select.value = consent === "granted" ? "granted" : "denied";
    }
}

banner?.addEventListener("click", ({ target }) => {
    const button = target instanceof Element ? target.closest<HTMLElement>("[data-consent-choice]") : null;
    if (button) {
        chooseConsent(button.dataset.consentChoice === "granted");
    }
});
select?.addEventListener("change", () => chooseConsent(select.value === "granted"));
// The app keeps its own cookie choice, so a referral the tag hasn't stored yet travels in the sign-in link.
const referral = referralParams();
for (const link of document.querySelectorAll<HTMLAnchorElement>("a[data-carry-referral]")) {
    const url = new URL(link.href);
    for (const [key, value] of referral) {
        url.searchParams.set(key, value);
    }
    link.href = url.href;
}
subscribeConsent(showConsent);
startAffiliateTag();
Effect.runFork(startAnalytics(TOKEN, visitorCountry()).pipe(Effect.ignoreCause));
