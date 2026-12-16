const CAMPAIGN_KEYS = new Set(["utm_campaign", "utm_content", "utm_medium", "utm_source", "utm_term"]);
const CAMPAIGN_TAG_MAX = 100;

function decoded(value: string): string | null {
    try {
        return decodeURIComponent(value.replaceAll("+", " ")).trim();
    } catch {
        return null;
    }
}

/**
 * Play returns the referrer the store link carried, such as "utm_source=meta&utm_campaign=x".
 * Parsed by hand because React Native's URLSearchParams has no reliable `get`. Only campaign tags are kept,
 * and Play's own default for untagged installs counts as none.
 */
export function installCampaign(referrer: string): Record<string, string> | null {
    const tags: Record<string, string> = {};
    for (const pair of referrer.split("&")) {
        const [key = "", raw = ""] = pair.split("=", 2);
        const value = decoded(raw);
        if (CAMPAIGN_KEYS.has(key) && value && value !== "(not set)" && value.length <= CAMPAIGN_TAG_MAX) {
            tags[`install_${key}`] = value;
        }
    }
    // Play fills in this pair for installs that came from no ad or tagged link.
    const organic =
        tags.install_utm_source === "google-play" &&
        tags.install_utm_medium === "organic" &&
        Object.keys(tags).length === 2;
    return Object.keys(tags).length > 0 && !organic ? tags : null;
}
