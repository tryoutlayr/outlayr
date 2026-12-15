import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import cloudflare from "@astrojs/cloudflare";
import { satteri } from "@astrojs/markdown-satteri";
import mdx from "@astrojs/mdx";
import preact from "@astrojs/preact";
import { THEME_SCRIPT } from "@outlayr/shared/theme";
import { SITE_URL } from "@outlayr/shared/urls";
import tailwindcss from "@tailwindcss/vite";
import { varlockVitePlugin } from "@varlock/vite-integration";
import type { AstroIntegration } from "astro";
import { defineConfig } from "astro/config";
import type { Plugin } from "vite";

import { buildOutput } from "./scripts/build-output";
import { PRELOAD_SCREEN } from "./src/lib/preload-screen";

const ANALYTICS_ORIGIN = "https://relay.tryoutlayr.com";
const AFFILIATE_ORIGIN = "https://go.klibon.com";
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

export default defineConfig({
    adapter: cloudflare({ imageService: "compile", prerenderEnvironment: "node" }),
    build: { assets: "assets", format: "file", inlineStylesheets: "never" },
    integrations: [preact({ compat: true }), mdx(), buildOutput(), noCspInDev(), replicaViewer()],
    markdown: { processor: satteri({ features: { smartPunctuation: false } }), syntaxHighlight: false },
    prefetch: { defaultStrategy: "hover", prefetchAll: true },
    security: {
        allowedDomains: [{ hostname: "**.tryoutlayr.com" }, { hostname: "tryoutlayr.com" }],
        csp: {
            directives: [
                "default-src 'self'",
                `img-src 'self' data: ${AFFILIATE_ORIGIN}`,
                "font-src 'self'",
                `connect-src 'self' ${ANALYTICS_ORIGIN} ${AFFILIATE_ORIGIN}`,
                "frame-ancestors 'self'",
                "base-uri 'self'",
                "form-action 'self'",
                "object-src 'none'",
            ],
            scriptDirective: {
                hashes: [THEME_SCRIPT, PRELOAD_SCREEN].map(
                    (script) => `sha256-${createHash("sha256").update(script).digest("base64")}` as const
                ),
                resources: ["'self'", ANALYTICS_ORIGIN, AFFILIATE_ORIGIN],
            },
            styleDirective: { resources: ["'self'", { kind: "attribute", resource: "'unsafe-inline'" }] },
        },
    },
    server: { port: 3001 },
    session: false,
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
            include: ["preact/devtools", "preact/jsx-dev-runtime", "preact", "preact/hooks", "preact/compat"],
            rolldownOptions: { tsconfig: false },
        },
        plugins: [browserCopy(), tailwindcss(), varlockVitePlugin({ ssrEdgeRuntime: true })],
    },
});
