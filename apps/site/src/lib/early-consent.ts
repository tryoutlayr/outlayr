import { ASK_FIRST, LEGACY_CONSENT } from "@outlayr/shared/analytics-privacy";

/**
 * Runs right after the banner, which is the LCP on phones that get it, so it cannot wait for PostHog to decide.
 * It shows the banner only when startAnalytics is sure to ask, and keeps an early tap for scripts/analytics.ts.
 */
export const EARLY_CONSENT = `try {
    const banner = document.currentScript.previousElementSibling;
    const [navigation] = performance.getEntriesByType("navigation");
    const country = navigation?.serverTiming?.find(({ name }) => name === "geo")?.description;
    const asks = !country || ${JSON.stringify([...ASK_FIRST])}.includes(country) || navigator.globalPrivacyControl === true;
    if (asks && !Object.keys(localStorage).some((key) => key.startsWith("${LEGACY_CONSENT}"))) {
        banner.hidden = false;
        banner.addEventListener("click", ({ target }) => {
            const button = target.closest("[data-consent-choice]");
            if (button) {
                banner.dataset.chosen = button.dataset.consentChoice;
                banner.hidden = true;
            }
        });
    }
} catch {}`;
