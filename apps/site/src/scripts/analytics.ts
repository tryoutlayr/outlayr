import { askForConsent, chooseCookies, startAffiliateTag } from "@outlayr/shared/affiliate";
import {
    analyticsStarted,
    chooseConsent,
    readConsent,
    startAnalytics,
    subscribeConsent,
} from "@outlayr/shared/analytics";
import * as Effect from "effect/Effect";

import { ENV } from "@/env";
import { askForAdsConsent, chooseAds, startMetaPixel } from "@/lib/meta-pixel";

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
        banner.hidden = !(askForConsent() || askForAdsConsent());
    }
    if (choice && select) {
        choice.hidden = consent === null;
        select.value = consent === "granted" ? "granted" : "denied";
    }
}

// PostHog drops a choice made before it starts, so an early tap hides the banner now and counts once it has.
function choose(granted: boolean) {
    if (banner) {
        banner.hidden = true;
    }
    void analyticsStarted.then(() => {
        chooseAds(granted);
        chooseCookies(granted);
    });
}

banner?.addEventListener("click", ({ target }) => {
    const button = target instanceof Element ? target.closest<HTMLElement>("[data-consent-choice]") : null;
    if (button) {
        choose(button.dataset.consentChoice === "granted");
    }
});
if (banner?.dataset.chosen) {
    choose(banner.dataset.chosen === "granted");
}
select?.addEventListener("change", () => chooseConsent(select.value === "granted"));
subscribeConsent(showConsent);
startAffiliateTag();
startMetaPixel();
Effect.runFork(
    startAnalytics(TOKEN, visitorCountry(), "site", ENV.VITE_PUBLIC_POSTHOG_REGION).pipe(Effect.ignoreCause)
);
