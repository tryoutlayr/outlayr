import { readdirSync } from "node:fs";

import { bindings, defineConfig, triggers } from "@cloudflare/config/public";

// Negative runWorkerFirst rules send even missing files straight to Static Assets.
const locales = readdirSync(new URL("src/i18n/", import.meta.url), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => `/${name}/*`);
const pages = readdirSync(new URL("src/pages/[...locale]/", import.meta.url), { withFileTypes: true }).flatMap(
    (file) => {
        if (file.isDirectory()) {
            return [`/${file.name}`, `/${file.name}.html`, `/${file.name}/*`];
        }
        const name = file.name.replace(/\.astro$/u, "");
        return file.name.endsWith(".astro") ? [`/${name}`, `/${name}.html`] : [];
    }
);

export default defineConfig(({ mode }) => ({
    worker: {
        name: "outlayr-site",
        entrypoint: "./src/worker.ts",
        compatibilityDate: "2026-12-08",
        compatibilityFlags: ["nodejs_compat"],
        assets: {
            htmlHandling: "none",
            notFoundHandling: "none",
            runWorkerFirst: ["/", ...pages, ...locales],
        },
        cache: { enabled: true },
        // tryoutlayr.com is attached as a custom domain outside this file, so workers.dev would stay on by default.
        workersDev: false,
        previewUrls: false,
        triggers: [triggers.scheduled({ schedule: "* * * * *" })],
        env: {
            ASSETS: bindings.assets(),
            DB: bindings.d1({ name: "outlayr-site", id: "69a0973a-0312-43a8-8a2d-96ce4b7321c7" }),
            MEDIA: bindings.r2({ name: "outlayr-site-media" }),
            IMAGES: bindings.images(),
            EMDASH_SITE_URL: bindings.text(mode === "development" ? "" : "https://tryoutlayr.com"),
            SITE_REVISION: bindings.text(process.env.SITE_REVISION ?? ""),
        },
    },
}));
