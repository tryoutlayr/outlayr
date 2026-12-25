import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { varlockVitePlugin } from "@varlock/vite-integration";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { intlayer } from "vite-intlayer";
import { defineConfig } from "vite-plus";

import { REACT_COMPILER } from "./react-compiler";

// Pro icons are licensed, so source builds without a token keep the free set.
const webIconsPro = fileURLToPath(
    new URL("../../packages/web-icons-pro/node_modules/@hugeicons-pro/core-solid-rounded/package.json", import.meta.url)
);
const navIconsAlias = existsSync(webIconsPro)
    ? { "#nav-icons": fileURLToPath(new URL("../../packages/web-icons-pro/src/index.ts", import.meta.url)) }
    : undefined;

const SECURITY_HEADERS = {
    // A signed-in page carries the visitor's whole ledger in its HTML, so no cache may keep one.
    "cache-control": "private, no-store",
    "content-security-policy": "frame-ancestors 'self'; base-uri 'self'; object-src 'none'",
    "permissions-policy": "camera=(), geolocation=(), microphone=(self)",
    "referrer-policy": "strict-origin-when-cross-origin",
    "strict-transport-security": "max-age=31536000",
    "x-content-type-options": "nosniff",
};
const UNFRAMEABLE = {
    headers: {
        ...SECURITY_HEADERS,
        "content-security-policy": "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
    },
};
const A_DAY = { headers: { "cache-control": "public, max-age=86400" } };
const PUBLIC_FILE_RULES = {
    // Every file under /assets is content-hashed by Vite, so a URL never changes meaning.
    "/assets/**": { headers: { "cache-control": "public, max-age=31536000, immutable" } },
    "/apple-touch-icon.png": A_DAY,
    "/favicon-dark.png": A_DAY,
    "/favicon-light.png": A_DAY,
    "/favicon.ico": A_DAY,
    "/favicon.svg": A_DAY,
    "/manifest.webmanifest": A_DAY,
    "/robots.txt": A_DAY,
    "/sitemap.xml": A_DAY,
};

export default defineConfig({
    environments: {
        client: {
            build: {
                rolldownOptions: {
                    output: {
                        codeSplitting: {
                            groups: [
                                {
                                    name: "boot",
                                    test: /\/apps\/app\/src\/(?:client|router)\.tsx$/u,
                                    includeDependenciesRecursively: true,
                                },
                                // Vendor only: shared app modules (pickers, form fields) would ride into Home,
                                // which never uses them.
                                {
                                    name: "shared",
                                    test: /node_modules/u,
                                    minShareCount: 12,
                                    maxModuleSize: 15_000,
                                },
                            ],
                        },
                    },
                },
            },
        },
    },
    plugins: [
        varlockVitePlugin({ ssrInjectMode: "resolved-env" }),
        tailwindcss(),
        intlayer(),
        tanstackStart({
            router: {
                codeSplittingOptions: {
                    // routeTree.gen imports every route file, so anything left unsplit lands in the entry chunk.
                    // `_app` keeps pendingComponent in its chunk so the Suspense inside it catches its first load.
                    splitBehavior: ({ routeId }) =>
                        routeId === "/_account/_app"
                            ? [["component"], ["loader"], ["errorComponent"], ["notFoundComponent"]]
                            : [
                                  ["component"],
                                  ["loader"],
                                  ["pendingComponent"],
                                  ["errorComponent"],
                                  ["notFoundComponent"],
                              ],
                },
            },
        }),
        nitro({
            // Left to itself the proxy sends gzip only, even to a browser that takes brotli.
            compressPublicAssets: { brotli: true, gzip: true },
            routeRules: {
                "/**": { headers: SECURITY_HEADERS },
                "/connect": UNFRAMEABLE,
                "/login": UNFRAMEABLE,
                // The photo route sets its own cache-control, which the rule above would overwrite. h3 resets
                // any inherited rule set to false, but types that only for cache, redirect and proxy.
                // @ts-expect-error -- see above.
                "/photos/**": { headers: false },
                ...PUBLIC_FILE_RULES,
            },
            // A file requested before its deploy is live would 404 with these cache headers, and Cloudflare keeps it.
            routes: Object.fromEntries(
                Object.keys(PUBLIC_FILE_RULES).map((path) => [path, "./src/server/missing-asset.ts"])
            ),
        }),
        // The plugin compiles client code only: a server render runs each component once, so a memo cache there
        // is pure cost.
        viteReact({ compiler: REACT_COMPILER }),
    ],
    resolve: {
        alias: navIconsAlias,
        tsconfigPaths: true,
    },
    server: {
        port: 3002,
    },
});
