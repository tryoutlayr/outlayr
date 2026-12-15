const CACHE_HOST = "https://edge-cache.invalid/";

// Each Worker isolate starts empty, so a value every visitor shares lives in the data center's cache instead.
export async function edgeCached<A>(key: string, ttlSeconds: number, load: () => Promise<A | null>): Promise<A | null> {
    const cache = typeof caches === "undefined" ? undefined : caches.default;
    const url = `${CACHE_HOST}${encodeURIComponent(key)}`;
    const hit = await cache?.match(url);
    if (hit) {
        // SAFETY: only this function writes under CACHE_HOST, and it writes `load()`'s value for the same key.
        return hit.json() as Promise<A>;
    }
    const value = await load();
    if (value !== null && cache) {
        await cache.put(url, Response.json(value, { headers: { "cache-control": `public, max-age=${ttlSeconds}` } }));
    }
    return value;
}
