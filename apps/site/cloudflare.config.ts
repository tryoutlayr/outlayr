import { readdirSync } from "node:fs";

import { bindings, defineConfig } from "@cloudflare/config/public";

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

export default defineConfig({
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
        env: {
            ASSETS: bindings.assets(),
            SITE_REVISION: bindings.text(process.env.SITE_REVISION ?? ""),
        },
    },
});
