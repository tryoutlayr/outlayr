import { describe, expect, it, vi } from "vite-plus/test";

import { PLACEHOLDER_BYTES } from "../../../packages/money/src/logo-placeholder.fixture";
import { findLogo, siteIconUrls } from "./sources";
import type { Fetcher } from "./sources";

function png(size: number): Uint8Array<ArrayBuffer> {
    const bytes = new Uint8Array(1024);
    bytes.set([0x89, 0x50, 0x4e, 0x47]);
    const view = new DataView(bytes.buffer);
    view.setUint32(16, size);
    view.setUint32(20, size);
    return bytes;
}

const image = (size: number) => new Response(png(size), { headers: { "content-type": "image/png" } });
const notFound = () => new Response(null, { status: 404 });
const blocked = () => new Response(null, { status: 403 });

const fetcher =
    (route: (url: string) => Response): Fetcher =>
    (url) =>
        Promise.resolve(route(url));

describe("findLogo", () => {
    it.each([
        { fast: notFound, scenario: "waits for a slow icon after a miss", size: 256 },
        { fast: () => image(128), scenario: "stops waiting when the fast icon is sharp", size: 128 },
    ])("$scenario", async ({ fast, size }) => {
        vi.useFakeTimers();
        try {
            const lookup = findLogo((url, init) => {
                if (url.includes("duckduckgo")) {
                    return Promise.resolve(fast());
                }
                return new Promise((resolve) => {
                    init?.signal?.addEventListener("abort", () => resolve(blocked()));
                    setTimeout(() => resolve(image(256)), 2000);
                });
            }, "example.com");
            await vi.advanceTimersByTimeAsync(3000);
            expect(await lookup).toMatchObject({ kind: "found", logo: { size } });
        } finally {
            vi.useRealTimers();
        }
    });

    it("serves an existing icon instead of starting a late upgrade that would miss the fill deadline", async () => {
        vi.useFakeTimers();
        try {
            const start = Date.now();
            const result = await findLogo(
                fetcher((url) => {
                    vi.setSystemTime(start + 4500);
                    const host = new URL(url).hostname;
                    if (host === "www.google.com") {
                        return image(48);
                    }
                    if (host === "www.example.com") {
                        return url.endsWith(".png") ? image(192) : new Response("<html></html>");
                    }
                    return notFound();
                }),
                "example.com"
            );
            expect(result).toMatchObject({ kind: "found", logo: { size: 48, source: "google" } });
        } finally {
            vi.useRealTimers();
        }
    });

    it("finds a relative icon behind a site's immediate HTML redirect", async () => {
        const result = await findLogo(
            fetcher((url) => {
                if (url === "https://www.example.com/") {
                    return new Response('<META HTTP-EQUIV="REFRESH" CONTENT="0;URL=https://www.example.com/store/">');
                }
                if (url === "https://www.example.com/store/") {
                    return new Response('<link rel="icon" href="brand.png">');
                }
                return url === "https://www.example.com/store/brand.png" ? image(128) : notFound();
            }),
            "example.com"
        );
        expect(result).toMatchObject({ kind: "found", logo: { size: 128, source: "site" } });
    });

    it("does not follow a refresh to an unrelated store", async () => {
        const visited: string[] = [];
        await findLogo(
            fetcher((url) => {
                visited.push(url);
                return url === "https://www.example.com/"
                    ? new Response('<meta http-equiv="refresh" content="0; url=//other.example.com/">')
                    : notFound();
            }),
            "example.com"
        );
        expect(visited).not.toContain("https://other.example.com/");
    });

    it("reads a site that only answers without www", async () => {
        const home = '<link rel="icon" href="https://shop.example.com/logo.png">';
        const result = await findLogo(
            fetcher((url) => {
                if (url === "https://shop.example.com/") {
                    return new Response(home);
                }
                return url === "https://shop.example.com/logo.png" ? image(192) : notFound();
            }),
            "shop.example.com"
        );
        expect(result.kind === "found" && result.logo.source).toBe("site");
    });

    it("finds a site's undeclared favicon when a provider and a touch icon stall", async () => {
        vi.useFakeTimers();
        try {
            const lookup = findLogo((url, init) => {
                if (url.includes("duckduckgo") || url.endsWith(".png")) {
                    return new Promise((resolve) => {
                        init?.signal?.addEventListener("abort", () => resolve(blocked()));
                        setTimeout(() => resolve(notFound()), 3000);
                    });
                }
                if (url === "https://www.sample.com/") {
                    return Promise.resolve(new Response("<html></html>"));
                }
                return Promise.resolve(url === "https://www.sample.com/favicon.ico" ? image(64) : notFound());
            }, "sample.com");
            const timeout = new Promise<null>((resolve) => {
                setTimeout(() => resolve(null), 5000);
            });
            const result = Promise.race([lookup, timeout]);
            await vi.advanceTimersByTimeAsync(5000);
            expect(await result).toMatchObject({ kind: "found", logo: { size: 64, source: "site" } });
        } finally {
            vi.useRealTimers();
        }
    });

    it.each([
        { href: "/", src: "//www.example.com/brand.png", accepted: true },
        { href: "/sponsors", src: "/brand.png", accepted: false },
        { href: "/", src: "https://other.example/brand.png", accepted: false },
    ])(
        "checks the home link and image origin for a storefront logo at $href ($src)",
        async ({ href, src, accepted }) => {
            const result = await findLogo(
                fetcher((url) => {
                    if (url === "https://www.example.com/") {
                        return new Response(`<a class="header-logo" href="${href}">\n<img src="${src}"></a>`);
                    }
                    return url.endsWith("/brand.png") ? image(65) : notFound();
                }),
                "example.com"
            );
            expect(result.kind === "found").toBe(accepted);
        }
    );

    it("does not cache Google's placeholder instead of the merchant's own icon", async () => {
        const result = await findLogo(
            fetcher((url) => {
                if (url.includes("google.com")) {
                    return new Response(PLACEHOLDER_BYTES, { headers: { "content-type": "image/png" } });
                }
                if (url === "https://www.example.com/") {
                    return new Response("<html></html>");
                }
                return url.endsWith("/favicon.ico") ? image(16) : notFound();
            }),
            "example.com"
        );
        expect(result).toMatchObject({ kind: "found", logo: { source: "site" } });
    });

    it("keeps DuckDuckGo's file when it is larger than Google's", async () => {
        const result = await findLogo(
            fetcher((url) => (url.includes("duckduckgo") ? image(256) : image(128))),
            "ulta.com"
        );
        expect(result.kind === "found" && result.logo.source).toBe("duckduckgo");
    });

    it("retries Google on www when the bare domain has no icon", async () => {
        const result = await findLogo(
            fetcher((url) =>
                url === "https://www.google.com/s2/favicons?domain=www.locatel.com.ve&sz=128" ? image(128) : notFound()
            ),
            "locatel.com.ve"
        );
        expect(result.kind === "found" && result.logo.size).toBe(128);
    });

    it("keeps a small icon over Wikidata's wide logo", async () => {
        const called: string[] = [];
        const result = await findLogo(
            fetcher((url) => {
                called.push(url);
                return new URL(url).hostname === "www.google.com" ? image(16) : notFound();
            }),
            "ebay.com"
        );
        expect(result.kind === "found" && result.logo.source).toBe("google");
        expect(called.some((url) => url.includes("wikidata"))).toBeFalsy();
    });

    it("refuses a file claiming an impossible size", async () => {
        const result = await findLogo(
            fetcher((url) => (new URL(url).hostname === "www.google.com" ? image(8192) : notFound())),
            "xfinity.com"
        );
        expect(result.kind).not.toBe("found");
    });

    it("uses Wikidata when no source has an icon", async () => {
        const result = await findLogo(
            fetcher((url) => {
                if (new URL(url).hostname === "query.wikidata.org") {
                    return Response.json({
                        results: { bindings: [{ logo: { value: "http://commons.wikimedia.org/x.svg" } }] },
                    });
                }
                if (new URL(url).hostname === "commons.wikimedia.org") {
                    return image(256);
                }
                return notFound();
            }),
            "ebay.com"
        );
        expect(result.kind === "found" && result.logo.source).toBe("wikidata");
    });

    it("reports a real miss only when every source answered", async () => {
        const answered = fetcher((url) =>
            url.includes("wikidata") ? Response.json({ results: { bindings: [] } }) : notFound()
        );
        expect((await findLogo(answered, "nothing.example")).kind).toBe("missing");
    });

    it("does not call a blocked lookup a miss", async () => {
        expect((await findLogo(fetcher(blocked), "blocked.example")).kind).toBe("unknown");
    });
});

describe("siteIconUrls", () => {
    it("reads unquoted icon links without treating lazy-load attributes as links", () => {
        const html = '<link rel=icon data-href="placeholder.png" href=logo.png>';
        const urls = siteIconUrls(html, "https://shop.example/");
        expect(urls).toContain("https://shop.example/logo.png");
        expect(urls).not.toContain("https://shop.example/placeholder.png");
    });

    it("reads icons relative to the page and skips Safari's one-colour mask", () => {
        const html = `<link rel="apple-touch-icon" href="/touch.png"><link rel="mask-icon" href="/mask.svg"><link rel="icon" href="https://cdn.example/i.png">`;
        expect(siteIconUrls(html, "https://www.example.com/")).toStrictEqual([
            "https://www.example.com/apple-touch-icon.png",
            "https://www.example.com/touch.png",
            "https://cdn.example/i.png",
            "https://www.example.com/favicon.ico",
        ]);
    });
});
