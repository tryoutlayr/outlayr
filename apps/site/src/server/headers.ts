export const SECURITY_HEADERS = {
    "cross-origin-opener-policy": "same-origin",
    "permissions-policy": "camera=(), geolocation=(), microphone=()",
    "referrer-policy": "strict-origin-when-cross-origin",
    "strict-transport-security": "max-age=31536000; includeSubDomains",
    "x-content-type-options": "nosniff",
    "x-frame-options": "SAMEORIGIN",
} as const;

const AN_HOUR = "public, max-age=3600";
const A_DAY = "public, max-age=86400";
const A_YEAR = "public, max-age=31536000";

export const FILE_CACHE: readonly (readonly [prefix: string, cacheControl: string])[] = [
    // Every file under /assets is content-hashed, so a URL never changes meaning.
    ["/assets/", `${A_YEAR}, immutable`],
    ["/badges/", A_YEAR],
    ["/media/logos/", A_YEAR],
    ["/apple-touch-icon.png", A_DAY],
    ["/brand-kit/", A_DAY],
    ["/favicon", A_DAY],
    ["/og/", A_DAY],
    ["/previews/", A_DAY],
    ["/templates/", A_DAY],
    ["/robots.txt", AN_HOUR],
    ["/screens/", A_DAY],
];

export const RSS_HEADERS = {
    "cache-control": AN_HOUR,
    "content-type": "application/rss+xml; charset=utf-8",
};

export function missingAsset(pathname: string): boolean {
    return (
        pathname === "/_image" ||
        pathname.endsWith("/blog/rss.xml") ||
        FILE_CACHE.some(([prefix]) => pathname.startsWith(prefix))
    );
}

export function secureResponse(response: Response): Response {
    const result = new Response(response.body, response);
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
        result.headers.set(name, value);
    }
    return result;
}
