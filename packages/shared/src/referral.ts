const CODE = /^[A-Za-z0-9_-]{1,64}$/u;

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
