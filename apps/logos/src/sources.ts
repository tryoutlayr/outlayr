import { isRealLogo } from "@outlayr/money/logo-acceptance";

import { imageInfo } from "./image";
import type { ImageInfo } from "./image";

export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

export interface FoundLogo extends ImageInfo {
    bytes: Uint8Array;
    source: string;
}

export type LookupResult = { kind: "found"; logo: FoundLogo } | { kind: "missing" } | { kind: "unknown" };

const SHARP_SIZE = 120;
// Leave a second of the Worker's five-second fill budget to store and serve a usable icon.
const UPGRADE_DEADLINE_MS = 4000;
const UPGRADE_WINDOW_MS = 650;
const SHARP_GRACE_MS = 100;
const SOURCE_HEAD_START_MS = 750;
const MAX_SIZE = 4096;
const MAX_SITE_ICONS = 6;
const SOURCE_TIMEOUT_MS = 3000;
export const BROWSER_AGENT =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const WIKIMEDIA_AGENT = "OutlayrLogos/1.0 (https://tryoutlayr.com; support@tryoutlayr.com)";

const LINK_TAG = /<link\b[^>]*>/gi;
const META_TAG = /<meta\b[^>]*>/gi;
const REFRESH = /\shttp-equiv\s*=\s*["']refresh["']/i;
const IMMEDIATE_URL = /\scontent\s*=\s*["']\s*0\s*;\s*url\s*=\s*([^"']+)["']/i;
const REL_ATTR = /\srel\s*=\s*(?:["']([^"']+)["']|([^\s>]+))/i;
const HREF_ATTR = /\shref\s*=\s*(?:["']([^"']+)["']|([^\s>]+))/i;
const HOME_LOGO = /(<a\b[^>]*\s(?:class|id)=["'][^"']*\blogo\b[^"']*["'][^>]*>)\s*<img\b[^>]*?\ssrc=["']([^"']+)["']/i;

type Attempt = { kind: "found"; logo: FoundLogo } | { kind: "missing" } | { kind: "unknown" };

const NOT_FOUND_STATUSES = new Set([404, 410]);

async function attempt(fetcher: Fetcher, url: string, source: string, agent = BROWSER_AGENT): Promise<Attempt> {
    try {
        const response = await fetcher(url, {
            headers: { "user-agent": agent },
            redirect: source === "header" ? "error" : "follow",
            signal: AbortSignal.timeout(SOURCE_TIMEOUT_MS),
        });
        if (!response.ok) {
            return { kind: NOT_FOUND_STATUSES.has(response.status) ? "missing" : "unknown" };
        }
        const bytes = new Uint8Array(await response.arrayBuffer());
        const info = imageInfo(bytes);
        return info === null || info.size > MAX_SIZE || !isRealLogo(response.status, info.contentType, bytes).ok
            ? { kind: "missing" }
            : { kind: "found", logo: { ...info, bytes, source } };
    } catch {
        return { kind: "unknown" };
    }
}

const larger = (a: FoundLogo | null, b: FoundLogo | null) => {
    if (a === null || b === null) {
        return a ?? b;
    }
    return b.size > a.size ? b : a;
};

export function siteIconUrls(html: string, base: string): string[] {
    const urls = [new URL("/apple-touch-icon.png", base).href];
    for (const tag of html.match(LINK_TAG) ?? []) {
        const relation = REL_ATTR.exec(tag);
        const rel = relation?.[1] ?? relation?.[2] ?? "";
        const address = HREF_ATTR.exec(tag);
        const href = address?.[1] ?? address?.[2];
        if (
            href &&
            /(?:^|\s)(?:icon|apple-touch-icon(?:-precomposed)?)(?:\s|$)/i.test(rel) &&
            URL.canParse(href, base)
        ) {
            urls.push(new URL(href, base).href);
        }
    }
    urls.push(new URL("/favicon.ico", base).href);
    return [...new Set(urls)].filter((url) => url.startsWith("https://")).slice(0, MAX_SITE_ICONS);
}

async function homePage(fetcher: Fetcher, url: string): Promise<{ base: string; page: string } | null> {
    try {
        const response = await fetcher(url, {
            headers: { "user-agent": BROWSER_AGENT },
            redirect: "follow",
            signal: AbortSignal.timeout(SOURCE_TIMEOUT_MS),
        });
        return response.ok ? { base: response.url || url, page: await response.text() } : null;
    } catch {
        return null;
    }
}

async function ownSite(fetcher: Fetcher, domain: string, record: (result: Attempt) => void): Promise<void> {
    const home = (await homePage(fetcher, `https://www.${domain}/`)) ?? (await homePage(fetcher, `https://${domain}/`));
    if (home === null) {
        return;
    }
    // Some homepages (NetUno) are just an HTML redirect. Follow one immediate, same-origin hop.
    const refresh = home.page.match(META_TAG)?.find((tag) => REFRESH.test(tag));
    const target = refresh && IMMEDIATE_URL.exec(refresh)?.[1];
    let landing = home;
    if (target && URL.canParse(target, home.base)) {
        const next = new URL(target, home.base);
        if (next.origin === new URL(home.base).origin && next.protocol === "https:" && next.href !== home.base) {
            landing = (await homePage(fetcher, next.href)) ?? home;
        }
    }
    const { base, page } = landing;
    const icons = await Promise.all(
        siteIconUrls(page, base).map(async (url) => {
            const result = await attempt(fetcher, url, "site");
            record(result);
            return result.kind === "found";
        })
    );
    if (icons.some(Boolean)) {
        return;
    }
    // Some storefronts expose a logo only in the home link. Ignore product images and third-party badges.
    const link = HOME_LOGO.exec(page);
    const anchor = link?.[1];
    const src = link?.[2];
    if (!anchor || !src || HREF_ATTR.exec(anchor)?.[1] !== "/" || !URL.canParse(src, base)) {
        return;
    }
    const targetUrl = new URL(src, base);
    if (
        targetUrl.protocol === "https:" &&
        targetUrl.origin === new URL(base).origin &&
        targetUrl.hostname.replace(/^www\./, "") === domain
    ) {
        record(await attempt(fetcher, targetUrl.href, "header"));
    }
}

async function wikidata(fetcher: Fetcher, domain: string): Promise<Attempt> {
    const sites = [`https://www.${domain}/`, `https://www.${domain}`, `https://${domain}/`, `https://${domain}`];
    const query = `SELECT ?logo WHERE { VALUES ?site { ${sites.map((site) => `<${site}>`).join(" ")} } ?item wdt:P856 ?site; wdt:P154 ?logo. } LIMIT 1`;
    try {
        const response = await fetcher(
            `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(query)}`,
            {
                headers: { accept: "application/sparql-results+json", "user-agent": WIKIMEDIA_AGENT },
                signal: AbortSignal.timeout(SOURCE_TIMEOUT_MS),
            }
        );
        if (!response.ok) {
            return { kind: "unknown" };
        }
        // SAFETY: only the one optional path below is read, and a missing value falls through to `missing`.
        const body = (await response.json()) as { results?: { bindings?: { logo?: { value?: string } }[] } };
        const file = body.results?.bindings?.[0]?.logo?.value;
        if (file === undefined) {
            return { kind: "missing" };
        }
        return await attempt(fetcher, `${file.replace("http://", "https://")}?width=256`, "wikidata", WIKIMEDIA_AGENT);
    } catch {
        return { kind: "unknown" };
    }
}

// A stalled provider should not consume the Worker's entire fill budget before fallbacks start.
async function headStart(sources: Promise<unknown>) {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const delay = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, SOURCE_HEAD_START_MS);
    });
    try {
        await Promise.race([sources, delay]);
    } finally {
        if (timer !== null) {
            clearTimeout(timer);
        }
    }
}

export async function findLogo(fetcher: Fetcher, domain: string): Promise<LookupResult> {
    const deadline = Date.now() + UPGRADE_DEADLINE_MS;
    const upgrades = new AbortController();
    const limited: Fetcher = (url, init) => {
        upgrades.signal.throwIfAborted();
        return fetcher(url, {
            ...init,
            signal: init?.signal ? AbortSignal.any([upgrades.signal, init.signal]) : upgrades.signal,
        });
    };
    let timer: ReturnType<typeof setTimeout> | null = null;
    let best: FoundLogo | null = null;
    let unknown = false;

    const record = (result: Attempt) => {
        if (result.kind !== "found") {
            unknown ||= result.kind === "unknown";
            return;
        }
        // Wikidata often returns wide wordmarks. Prefer even a small merchant icon.
        const wordmark = result.logo.source === "wikidata";
        if (wordmark && best !== null) {
            return;
        }
        best = best?.source === "wikidata" ? result.logo : larger(best, result.logo);
        if (timer === null) {
            const wait = !wordmark && result.logo.size >= SHARP_SIZE ? SHARP_GRACE_MS : UPGRADE_WINDOW_MS;
            timer = setTimeout(() => upgrades.abort(), Math.min(wait, deadline - Date.now()));
        }
    };
    const iconServices = (host: string) =>
        Promise.all([
            attempt(limited, `https://www.google.com/s2/favicons?domain=${host}&sz=128`, "google").then(record),
            attempt(limited, `https://icons.duckduckgo.com/ip3/${host}.ico`, "duckduckgo").then(record),
        ]);
    const needsUpgrade = () =>
        best === null || (best.size < SHARP_SIZE && Date.now() < deadline && !upgrades.signal.aborted);

    try {
        const primary = iconServices(domain);
        await headStart(primary);
        const icons = needsUpgrade()
            ? Promise.all([primary, iconServices(`www.${domain}`), ownSite(limited, domain, record)])
            : primary;
        await headStart(icons);
        const fallback = best === null ? wikidata(limited, domain).then(record) : undefined;
        await Promise.all([icons, fallback]);
    } finally {
        if (timer !== null) {
            clearTimeout(timer);
        }
    }
    if (best !== null) {
        return { kind: "found", logo: best };
    }
    return { kind: unknown ? "unknown" : "missing" };
}
