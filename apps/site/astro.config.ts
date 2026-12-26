import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import cloudflare from "@astrojs/cloudflare";
import { cacheCloudflare } from "@astrojs/cloudflare/cache";
import { satteri } from "@astrojs/markdown-satteri";
import mdx from "@astrojs/mdx";
import preact from "@astrojs/preact";
import react from "@astrojs/react";
import { d1, r2 } from "@emdash-cms/cloudflare";
import { fieldKitPlugin } from "@emdash-cms/plugin-field-kit";
import { DEFAULT_LOCALE, SITE_LOCALES } from "@outlayr/shared/i18n";
import { THEME_SCRIPT } from "@outlayr/shared/theme";
import { SITE_URL } from "@outlayr/shared/urls";
import tailwindcss from "@tailwindcss/vite";
import { varlockVitePlugin } from "@varlock/vite-integration";
import type { AstroIntegration } from "astro";
import { defineConfig } from "astro/config";
import emdash from "emdash/astro";
import type { Plugin } from "vite";

import { buildOutput } from "./scripts/build-output";
import { EARLY_CONSENT } from "./src/lib/early-consent";
import { PRELOAD_SCREEN } from "./src/lib/preload-screen";

const ANALYTICS_ORIGIN = "https://relay.tryoutlayr.com";
const AFFILIATE_ORIGIN = "https://go.klibon.com";
const FACEBOOK_PIXEL_SCRIPT = "https://connect.facebook.net";
const FACEBOOK_PIXEL_ORIGIN = "https://www.facebook.com";

// Preact's compat option aliases React globally, including EmDash's admin and its plugins.
const SITE_JSX = /\/(?:apps\/(?:site|native)|packages\/shared)\/src\//u;
function siteCompat(): Plugin {
    return {
        name: "outlayr:site-compat",
        enforce: "pre",
        resolveId: {
            filter: { id: /^(?:react|p?react\/jsx(?:-dev)?-runtime)$/u },
            handler(id, importer) {
                if (importer && (SITE_JSX.test(importer) || importer.includes("/@hugeicons/react/"))) {
                    // No importer: packages/shared does not install preact, so it resolves from the site.
                    return this.resolve(id === "react" ? "preact/compat" : id.replace(/^react\//u, "preact/"));
                }
            },
        },
    };
}

// Node prerenders static pages and cannot import the Worker bindings in EmDash middleware.
function prerenderWithoutCms(): Plugin {
    const id = "\0outlayr:skip-cms";
    return {
        name: "outlayr:prerender-without-cms",
        enforce: "pre",
        applyToEnvironment: (environment) => environment.name === "prerender",
        resolveId: {
            filter: { id: /^emdash\/(?:internal\/)?middleware(?:\/|$)/u },
            handler: () => id,
        },
        load(moduleId) {
            if (moduleId === id) {
                return "export const onRequest = (_, next) => next()";
            }
        },
    };
}

// The browser reads its copy from the page, so no dictionary ships in a script.
function browserCopy(): Plugin {
    return {
        applyToEnvironment: (environment) => environment.name === "client",
        enforce: "pre",
        name: "outlayr:browser-copy",
        resolveId: {
            filter: { id: /^@\/lib\/copy$/u },
            handler: () => new URL("src/lib/copy.browser.ts", import.meta.url).pathname,
        },
    };
}

// Vite's dev server styles pages inline, which the policy forbids.
function noCspInDev(): AstroIntegration {
    return {
        hooks: {
            "astro:config:setup": ({ command, updateConfig }) => {
                if (command === "dev") {
                    updateConfig({ security: { csp: false } });
                }
            },
        },
        name: "outlayr:no-csp-in-dev",
    };
}

// The app screens the site draws, each alone, on the dev server only.
function replicaViewer(): AstroIntegration {
    return {
        hooks: {
            "astro:config:setup": ({ command, injectRoute }) => {
                if (command === "dev") {
                    injectRoute({
                        entrypoint: new URL("src/dev/replicas.astro", import.meta.url),
                        pattern: "/replicas",
                    });
                }
            },
        },
        name: "outlayr:replica-viewer",
    };
}

const cms: AstroIntegration = emdash({
    database: d1({ binding: "DB", session: "primary-first", coalesce: true }),
    storage: r2({ binding: "MEDIA" }),
    plugins: [
        fieldKitPlugin(),
        {
            id: "indexnow",
            version: "1.0.0",
            entrypoint: fileURLToPath(new URL("src/server/indexnow.ts", import.meta.url)),
        },
    ],
    toolbar: false,
    fonts: false,
});

const setup = cms.hooks["astro:config:setup"];
cms.hooks["astro:config:setup"] = async (context) => {
    await setup?.({
        ...context,
        // EmDash also claims the ledger MCP server's RFC 9728 discovery endpoint.
        injectRoute(route) {
            if (route.pattern === "/.well-known/oauth-protected-resource") {
                context.injectRoute({ ...route, pattern: `${route.pattern}/_emdash/api/mcp` });
            } else if (!route.pattern.startsWith("/sitemap")) {
                context.injectRoute(route);
            }
        },
    });
};

export default defineConfig({
    adapter: cloudflare({
        imageService: { build: "compile", runtime: "cloudflare-binding" },
        prerenderEnvironment: "node",
    }),
    build: { assets: "assets", format: "file", inlineStylesheets: "never" },
    cache: { provider: cacheCloudflare() },
    i18n: { defaultLocale: DEFAULT_LOCALE, locales: [...SITE_LOCALES], routing: "manual" },
    integrations: [
        preact({ exclude: /node_modules/u }),
        react({ exclude: SITE_JSX }),
        mdx(),
        buildOutput(),
        noCspInDev(),
        replicaViewer(),
        cms,
    ],
    markdown: { processor: satteri({ features: { smartPunctuation: false } }), syntaxHighlight: false },
    prefetch: { defaultStrategy: "hover", prefetchAll: true },
    security: {
        allowedDomains: [{ hostname: "**.tryoutlayr.com" }, { hostname: "tryoutlayr.com" }],
        csp: {
            directives: [
                "default-src 'self'",
                `img-src 'self' data: ${AFFILIATE_ORIGIN} ${FACEBOOK_PIXEL_ORIGIN}`,
                "font-src 'self'",
                `connect-src 'self' ${ANALYTICS_ORIGIN} ${AFFILIATE_ORIGIN} ${FACEBOOK_PIXEL_ORIGIN}`,
                "frame-ancestors 'self'",
                "base-uri 'self'",
                "form-action 'self'",
                "object-src 'none'",
            ],
            scriptDirective: {
                hashes: [THEME_SCRIPT, PRELOAD_SCREEN, EARLY_CONSENT].map(
                    (script) => `sha256-${createHash("sha256").update(script).digest("base64")}` as const
                ),
                resources: ["'self'", ANALYTICS_ORIGIN, AFFILIATE_ORIGIN, FACEBOOK_PIXEL_SCRIPT],
            },
            styleDirective: { resources: ["'self'", { kind: "attribute", resource: "'unsafe-inline'" }] },
        },
    },
    server: { port: 3001 },
    site: SITE_URL,
    trailingSlash: "never",
    vite: {
        // The Workers dev server follows ?raw back to the module, pulling the entire Expo app into SSR.
        define: {
            __CONSENT_SOURCE__: JSON.stringify(
                readFileSync(new URL("../native/src/lib/posthog-consent.ts", import.meta.url), "utf-8")
            ),
        },
        environments: { prerender: { resolve: { noExternal: ["@hugeicons/react"] } } },
        // The app replicas import native source. The site optimizer cannot resolve Expo's tsconfig.
        optimizeDeps: {
            exclude: ["@hugeicons/react"],
            include: ["preact/devtools", "preact/jsx-dev-runtime", "preact", "preact/hooks", "preact/compat"],
            rolldownOptions: { tsconfig: false },
        },
        plugins: [
            prerenderWithoutCms(),
            siteCompat(),
            browserCopy(),
            tailwindcss(),
            varlockVitePlugin({ ssrEdgeRuntime: true }),
        ],
    },
});
