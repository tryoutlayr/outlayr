import { ASK_FIRST, BANNER_GRANTS, LEGACY_CONSENT } from "@outlayr/shared/analytics-privacy";

/**
 * Runs right after the banner, which is the LCP on phones that get it, so it cannot wait for PostHog to decide.
 * It shows the banner only when startAnalytics is sure to ask. Until scripts/analytics.ts marks the banner live,
 * a tap is stored where PostHog and the tags look, so leaving the page or refusing in another tab still counts.
 */
export const EARLY_CONSENT = `try {
    const script = document.currentScript;
    const banner = script.previousElementSibling;
    const [navigation] = performance.getEntriesByType("navigation");
    const country = navigation?.serverTiming?.find(({ name }) => name === "geo")?.description;
    const asks = !country || "${[...ASK_FIRST].join(" ")}".split(" ").includes(country) || navigator.globalPrivacyControl === true;
    const answered = document.cookie.includes("${LEGACY_CONSENT}") || Object.keys(localStorage).some((key) => key.startsWith("${LEGACY_CONSENT}"));
    if (asks && !answered) {
        banner.hidden = false;
        banner.addEventListener("click", ({ target }) => {
            const choice = target.closest("[data-consent-choice]")?.dataset.consentChoice;
            if (!choice || "live" in banner.dataset) {
                return;
            }
            const key = "${LEGACY_CONSENT}" + script.dataset.token;
            if (choice === "granted") {
                "${Object.values(BANNER_GRANTS).join(" ")}".split(" ").forEach((grant) => localStorage.setItem(grant, "true"));
                localStorage.setItem(key, "1");
            } else {
                localStorage.setItem(key, "0");
                localStorage.setItem(key + "_out_at", Date.now());
            }
            banner.hidden = true;
        });
    }
} catch {}`;
