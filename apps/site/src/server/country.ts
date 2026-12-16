import type { AstroGlobal } from "astro";

export function visitorCountry({
    cache,
    request,
    response,
}: Pick<AstroGlobal, "cache" | "request" | "response">): string | null {
    const header = request.headers.get("cf-ipcountry");
    const country = request.cf?.country ?? header;
    response.headers.append("Vary", "CF-IPCountry");
    // Only share a render if Workers Cache can see the same country the page used.
    if (cache.enabled && country && header === country && !request.headers.has("authorization")) {
        response.headers.set("Cache-Control", "no-cache");
        cache.set({ maxAge: 600 });
    }
    return country;
}
