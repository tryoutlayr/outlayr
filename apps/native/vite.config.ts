import { hash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { defineConfig } from "vite-plus";
import type { Plugin } from "vite-plus";

const here = (file: string): string => fileURLToPath(new URL(file, import.meta.url));

const REACT_NATIVE_PACKAGES =
    /\/node_modules\/(?:@material\/material-color-utilities|drizzle-orm|expo[^/]*|@expo(?:-google-fonts)?\/[^/]+|react-native[^/]*|@react-native[^/]*\/[^/]+|@shopify\/react-native-skia|@hugeicons\/react-native|@legendapp\/list|@better-auth\/expo|@revenuecat\/[^/]+|panelui-native|uniwind|posthog-react-native|number-flow-react-native|thinking-orbs)\//;

// Tests that run the real backend load these. OpenTelemetry's `module` build has no file extensions, so Node can't
// import it under Metro's conditions, and only what is bundled with its importer escapes Node.
const BACKEND_PACKAGES = /\/node_modules\/(?:@tanstack\/ai-anthropic|@anthropic-ai\/sdk|@opentelemetry\/api)\//;

const REANIMATED_WEB_ONLY = new Set([
    "initializers",
    "mutables",
    "mappers",
    "ConfigHelper",
    "UpdateLayoutAnimations",
    "useAnimatedRef",
    "useAnimatedStyle",
    "WorkletEventHandler",
    "JSPropsUpdater",
    "updateProps",
    "util",
    "AnimatedComponent",
]);

const reanimatedWebOnly: Plugin = {
    enforce: "pre",
    name: "outlayr:reanimated-web-only",
    resolveId(source, importer) {
        const webOnly =
            importer?.includes("/react-native-worklets/") ||
            (importer?.includes("/react-native-reanimated/") &&
                REANIMATED_WEB_ONLY.has(source.split("/").at(-1) ?? ""));
        if (!(webOnly && source.startsWith(".") && importer)) {
            return null;
        }
        const base = path.resolve(path.dirname(importer), source);
        return [".ts", ".tsx", ".js", "/index.ts", "/index.js"]
            .map((ext) => base + ext)
            .find((file) => existsSync(file));
    },
};

const sqlAsText: Plugin = {
    name: "outlayr:sql-as-text",
    transform: (code, id) => (id.endsWith(".sql") ? `export default ${JSON.stringify(code)};` : null),
};

const METRO_ENTRY_POINTS = {
    conditions: ["react-native", "import", "module", "default"],
    mainFields: ["react-native", "module", "main"],
};

type Os = "ios" | "android";

type BabelTransformOptions =
    | {
          babelrc: false;
          configFile: false;
          filename: string;
          parserOpts: { plugins: string[] };
          plugins: string[];
          sourceMaps: true;
      }
    | {
          babelrc: false;
          caller: Record<string, boolean | string>;
          configFile: string;
          cwd: string;
          envName: "production";
          filename: string;
          presets: [string, { enableBabelRuntime: false }][];
          sourceMaps: true;
      };

const presetPath = createRequire(import.meta.url).resolve("babel-preset-expo");

const babel: {
    transformAsync: (
        code: string,
        options: BabelTransformOptions
    ) => Promise<{
        code?: string | null;
        map?: { mappings: string; names: string[]; sources: string[]; version: number } | null;
    } | null>;
} = createRequire(presetPath)("@babel/core");

const APP_SOURCE = `${here("src")}/`;
// `test-*.ts` helpers run in Node only (the root lint config's NODE_SIDE_FILES), so they stay uncompiled.
const isShippedSource = (id: string) =>
    id.startsWith(APP_SOURCE) && /\.tsx?$/.test(id) && !/(?:\.test\.tsx?|\/test-[^/]*\.ts)$/.test(id);

const BABEL_CONFIG = here("babel.config.js");
// Vitest keys its module cache on plugin names and config files, not on what a plugin reads, so a Babel config
// change has to show in the name.
const BABEL_CONFIG_HASH = hash("sha1", readFileSync(BABEL_CONFIG, "utf-8"), "hex").slice(0, 8);

// Tests run the app's code through the same React Compiler pass as a release bundle, so a hook test catches
// what only the compiled hook does: a dropped dependency, a stale cached value, a closure kept too long.
const releaseCompile = (os: Os): Plugin => ({
    enforce: "pre",
    name: `outlayr:release-compile-${os}-${BABEL_CONFIG_HASH}`,
    async transform(code, id) {
        if (!isShippedSource(id)) {
            return null;
        }
        const result = await babel.transformAsync(code, {
            babelrc: false,
            caller: {
                bundler: "metro",
                engine: "hermes",
                isDev: false,
                isNodeModule: false,
                isServer: false,
                name: "metro",
                platform: os,
                supportsReactCompiler: true,
                supportsStaticESM: true,
            },
            configFile: BABEL_CONFIG,
            cwd: here("."),
            envName: "production",
            filename: id,
            // Node runs these modules, so Babel inlines its helpers instead of importing Metro's runtime copies.
            presets: [[presetPath, { enableBabelRuntime: false }]],
            sourceMaps: true,
        });
        return result?.code ? { code: result.code, map: result.map } : null;
    },
});

const WORKLET_SOURCE = /worklet|useAnimated|useDerivedValue|useFrameCallback|runOnUI|scheduleOn/;

// For what the release compile skips (tests, workspace packages); babel-preset-expo already runs this plugin.
const worklets: Plugin = {
    enforce: "pre",
    name: "outlayr:worklets",
    async transform(code, id) {
        if (
            isShippedSource(id) ||
            !/\/src\/.*\.tsx?$/.test(id) ||
            id.includes("/node_modules/") ||
            !WORKLET_SOURCE.test(code)
        ) {
            return null;
        }
        const result = await babel.transformAsync(code, {
            babelrc: false,
            configFile: false,
            filename: id,
            parserOpts: { plugins: ["typescript", "jsx"] },
            plugins: ["react-native-worklets/plugin"],
            sourceMaps: true,
        });
        return result?.code ? { code: result.code, map: result.map } : null;
    },
};

const ANDROID_TESTS = "src/**/*.android.test.ts";
const DOMAIN_TESTS = "src/domain/**/*.test.ts";

const extensionsFor = (os: Os): string[] =>
    [os, "native", ""].flatMap((platform) =>
        [".ts", ".tsx", ".js", ".mjs", ".json"].map((ext) => (platform ? `.${platform}${ext}` : ext))
    );

export default defineConfig({
    plugins: [reanimatedWebOnly, sqlAsText, worklets],
    resolve: {
        ...METRO_ENTRY_POINTS,
        alias: [
            { find: /^@\/assets\/(.*)$/, replacement: here("assets/$1") },
            { find: /^@\/env$/, replacement: here("test/env.ts") },
            { find: /^@\/(.*)$/, replacement: here("src/$1") },
            {
                find: /^react-native\/Libraries\/Utilities\/codegenNativeComponent$/,
                replacement: here("test/codegen-native-component.ts"),
            },
            { find: /^react-native(?:\/.*)?$/, replacement: here("test/react-native.ts") },
            { find: /^expo(?:-asset|-modules-core)?(?:\/.*)?$/, replacement: here("test/expo.ts") },
            { find: /^react-native-is-edge-to-edge$/, replacement: here("test/is-edge-to-edge.ts") },
            { find: /^react-native-purchases$/, replacement: here("test/react-native-purchases.ts") },
            { find: /^react-native-worklets$/, replacement: "react-native-worklets/src/mock" },
        ],
    },
    environments: { ssr: { resolve: METRO_ENTRY_POINTS } },
    run: {
        tasks: {
            "i18n:build": {
                command: "intlayer build",
                cache: {
                    // The generated dictionaries are the output; making them inputs would fingerprint
                    // the task on what it writes. The cache and tmp dirs are intlayer-internal and
                    // churn on every run, so they stay out of both lists.
                    input: [{ auto: true }, "!.intlayer/**"],
                    output: [{ auto: true }, "!.intlayer/cache/**", "!.intlayer/tmp/**"],
                },
            },
        },
    },
    test: {
        allowOnly: false,
        fsModuleCache: true,
        testTimeout: 30_000,
        globalSetup: "test/global-setup.ts",
        server: { deps: { inline: [REACT_NATIVE_PACKAGES, BACKEND_PACKAGES] } },
        setupFiles: ["test/setup.ts"],
        projects: [
            {
                extends: true,
                plugins: [releaseCompile("ios")],
                resolve: { extensions: extensionsFor("ios") },
                test: { name: "ios", include: ["src/**/*.test.{ts,tsx}"], exclude: [ANDROID_TESTS, DOMAIN_TESTS] },
            },
            {
                extends: true,
                plugins: [releaseCompile("ios")],
                resolve: { extensions: extensionsFor("ios") },
                // Lint keeps domain pure, so its files can share a worker instead of each loading every module again.
                test: { name: "domain", include: [DOMAIN_TESTS], isolate: false },
            },
            {
                extends: true,
                plugins: [releaseCompile("android")],
                resolve: { extensions: extensionsFor("android") },
                test: { name: "android", include: [ANDROID_TESTS], env: { EXPO_OS: "android" } },
            },
        ],
    },
});
