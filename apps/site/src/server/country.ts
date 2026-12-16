import type { AstroGlobal } from "astro";

// A zone Transform Rule sets this from ip.src.country. Workers never receive cf-ipcountry,
// and Workers Cache can only vary on a request header.
const COUNTRY_HEADER = "x-visitor-country";

export function visitorCountry({
    cache,
    request,
    response,
}: Pick<AstroGlobal, "cache" | "request" | "response">): string | null {
    const header = request.headers.get(COUNTRY_HEADER);
    const country = request.cf?.country ?? header;
    response.headers.append("Vary", COUNTRY_HEADER);
    // Only share a render if Workers Cache can see the same country the page used.
    if (cache.enabled && country && header === country && !request.headers.has("authorization")) {
        response.headers.set("Cache-Control", "no-cache");
        cache.set({ maxAge: 600, tags: ["guides", "compare"] });
    }
    return country;
}
