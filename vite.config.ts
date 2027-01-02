import { fileURLToPath } from "node:url";

import ultraciteFmt from "ultracite/oxfmt";
import antiSlop from "ultracite/oxlint/anti-slop";
import core from "ultracite/oxlint/core";
import react from "ultracite/oxlint/react";
import tanstack from "ultracite/oxlint/tanstack";
import vitest from "ultracite/oxlint/vitest";
import { defineConfig } from "vite-plus";
import type { OxlintOverride } from "vite-plus/lint";

// Why each rule is on, off or scoped, and why apps/screenshots is ignored: docs/internals/linting.md.
const projectIgnores = [
    ".impeccable",
    "apps/screenshots/*",
    "apps/site/src/stageshow",
    "apps/site/emdash-env.d.ts",
    "!apps/screenshots/scripts",
    "**/.expo",
    "**/.vscode",
    "**/drizzle",
    "**/uniwind-types.d.ts",
    "**/ios",
    "**/android",
    "**/Pods",
    "**/*.icon",
    "**/.agents",
    "**/.playwright-mcp",
    "**/.claude",
    "skills-lock.json",
    "packages/backend/convex/*.ts",
    "!packages/backend/convex/auth.config.ts",
    "!packages/backend/convex/convex.config.ts",
    "!packages/backend/convex/http.ts",
];

// gt translate rewrites these in its own JSON style; reformatting them would churn every run.
const formatOnlyIgnores = ["**/*.html", "**/*.md", "apps/site/gt-lock.json", "apps/site/src/i18n/*/*.json"];

const NATIVE_SOURCE = "apps/native/src/**";
const HERMES_SOURCE = [
    NATIVE_SOURCE,
    "packages/backend/confect/lib/syncTables.ts",
    "packages/money/src/**",
    "packages/importer/src/**",
];
const SHIPPED_SOURCE = ["apps/native/src/**", "apps/site/src/**", "apps/app/src/**", "packages/*/src/**"];
const TEST_FILES = ["**/*.test.{ts,tsx,mts,cts,js,jsx,mjs,cjs}", "**/*.spec.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"];
const NODE_SIDE_FILES = [
    "**/*.test.{ts,tsx}",
    "**/*.spec.{ts,tsx}",
    "**/test-*.ts",
    "**/test.helpers.ts",
    "apps/native/test/**",
    "**/scripts/**",
];

// An override replaces `no-restricted-imports` options rather than merging them, so each override restates these.
const LIVE_QUERY_IMPORT = {
    importNames: ["useLiveQuery"],
    message:
        "Drizzle's useLiveQuery renders one empty frame before its query answers. Import useLiveQuery from @/data/live-query, which reads in render.",
    name: "drizzle-orm/expo-sqlite",
};
const HAPTICS_IMPORT = {
    message: "A direct call fires whatever the Haptics setting says. Use useHaptics from @/lib/use-haptics.",
    name: "expo-haptics",
};
const SECURE_STORE_IMPORT = {
    message:
        "Secure storage is the SecureStorage service in @/lib/secure-storage; reach it with `yield* SecureStorage`. Only lib/cloud-runtime.ts keeps the synchronous API better-auth's storage adapter needs.",
    name: "expo-secure-store",
};
const ICON_BARREL_IMPORTS = ["solid", "stroke"].map((weight) => ({
    message: `The pack barrel is 6-12MB and Metro ships all of it. Import the icon by path: @hugeicons-pro/core-${weight}-rounded/<Name>Icon.`,
    name: `@hugeicons-pro/core-${weight}-rounded`,
}));
const EFFECT_ROOT_IMPORT = {
    message:
        "The effect root re-exports every module and Metro does not tree-shake. Import the subpath: effect/Schema.",
    name: "effect",
};
const RENDER_TEST_IMPORT = {
    importNames: ["fireEvent", "render", "screen"],
    message:
        "Render tests live only under lib, data, i18n and theme, to guard auth, sync or data reset. Test the logic as a pure function and check the screen on a simulator.",
    name: "@testing-library/react",
};
const REPLACED_KIT_IMPORTS = {
    group: ["@base-ui/react", "cmdk", "panelui-web", "sonner"].flatMap((name) => [name, `${name}/**`]),
    message:
        "The web app's kit is UI SDK, through the wrappers in @/components/ui. docs/internals/web-ui-sdk.md says how to add a missing one.",
};
const BARE_KIT_IMPORT = {
    group: ["@ui-sdk/react", "@ui-sdk/react/**"],
    message:
        "Import the wrapper from @/components/ui: it has our look and works around the kit's traps. docs/internals/web-ui-sdk.md says how to add a missing one.",
};
const NATIVE_RESTRICTED_IMPORTS = [
    EFFECT_ROOT_IMPORT,
    LIVE_QUERY_IMPORT,
    HAPTICS_IMPORT,
    SECURE_STORE_IMPORT,
    ...ICON_BARREL_IMPORTS,
];
const DOMAIN_RESTRICTED_PATTERNS = [
    {
        allowTypeImports: true,
        group: [
            "react",
            "react-native",
            "react-native-*",
            "expo",
            "expo-*",
            "@expo/*",
            "@react-native/*",
            "@react-native-*/*",
            "@react-navigation/*",
        ],
        message:
            "domain is pure: move the platform call to lib/ or state/ and pass the value in, or make the import `import type` if it is only a type.",
    },
    {
        allowTypeImports: true,
        group: [
            "@/components/*",
            "@/contexts/*",
            "@/navigation/*",
            "@/screens/*",
            "@/hooks/*",
            "@/app/*",
            "@/state/*",
            "@/widgets/*",
            "@/lib/*",
            "@/data/*",
            "@/db/*",
            "../components/*",
            "../contexts/*",
            "../navigation/*",
            "../screens/*",
            "../hooks/*",
            "../app/*",
            "../state/*",
            "../widgets/*",
            "../lib/*",
            "../data/*",
            "../db/*",
        ],
        message:
            "domain is pure: move the IO, data or UI concern to lib/, data/ or state/ and pass the value in. A pure helper belongs in domain; an `import type` from these layers is fine.",
    },
];

const PADDING_RULES = [
    "padding-around-after-all-blocks",
    "padding-around-after-each-blocks",
    "padding-around-before-all-blocks",
    "padding-around-before-each-blocks",
    "padding-around-describe-blocks",
    "padding-around-expect-groups",
    "padding-around-test-blocks",
];
const RUNNER_OPT_OUT = [
    "expect-expect",
    "max-expects",
    "no-conditional-expect",
    ...PADDING_RULES,
    "prefer-each",
    "require-to-throw-message",
    "require-top-level-describe",
];
const VITEST_ONLY_OPT_OUT = ["prefer-describe-function-title", "require-mock-type-parameters"];
const REACT_COMPILER_RULES = [
    "capitalized-calls",
    "error-boundaries",
    "exhaustive-effect-dependencies",
    "globals",
    "hooks",
    "immutability",
    "incompatible-library",
    "invariant",
    "memo-dependencies",
    "no-deriving-state-in-effects",
    "preserve-manual-memoization",
    "purity",
    "refs",
    "rule-suppression",
    "set-state-in-effect",
    "set-state-in-render",
    "static-components",
    "syntax",
    "unsupported-syntax",
    "use-memo",
    "void-use-memo",
];

// A plugin's rule only resolves in a block that enables the plugin, so opt-outs merge into the preset's own overrides.
const scopeTo = (prefix: string, plugin: string, extraOptOut: string[], preset: { overrides?: OxlintOverride[] }) =>
    (preset.overrides ?? []).map((override) => ({
        ...override,
        files: override.files.map((glob) => `${prefix}/${glob}`),
        rules: {
            ...override.rules,
            ...Object.fromEntries([...RUNNER_OPT_OUT, ...extraOptOut].map((rule) => [`${plugin}/${rule}`, "off"])),
        },
    }));

export default defineConfig({
    fmt: {
        ...ultraciteFmt,
        ignorePatterns: [...ultraciteFmt.ignorePatterns, ...formatOnlyIgnores, ...projectIgnores],
        printWidth: 120,
        tabWidth: 4,
    },
    lint: {
        // anti-slop goes last: it turns off two core rules that fight it, and a later config wins.
        extends: [core, react, tanstack, antiSlop],
        globals: {
            __DEV__: "readonly",
        },
        ignorePatterns: [...core.ignorePatterns, ...projectIgnores],
        jsPlugins: [
            "oxlint-tailwindcss",
            {
                name: "outlayr",
                specifier: fileURLToPath(new URL("packages/config/oxlint/plugin.mjs", import.meta.url)),
            },
        ],
        overrides: [
            ...scopeTo(
                "apps/native",
                "vitest",
                [...VITEST_ONLY_OPT_OUT, "prefer-import-in-mock", "prefer-to-be-falsy", "prefer-to-be-truthy"],
                vitest
            ),
            ...scopeTo("packages", "vitest", VITEST_ONLY_OPT_OUT, vitest),
            {
                files: NODE_SIDE_FILES,
                rules: {
                    "anti-slop/no-known-value-widening": "off",
                    "anti-slop/no-module-mocking": "off",
                    "anti-slop/no-runtime-typeof": "off",
                    "anti-slop/no-unknown-parameters": "off",
                    "anti-slop/no-unknown-returns": "off",
                    "anti-slop/no-unsafe-dictionary-type": "off",
                    "anti-slop/require-safety-comment-for-type-assertion": "off",
                    "eslint/class-methods-use-this": "off",
                    "eslint/max-classes-per-file": "off",
                    "eslint/no-await-in-loop": "off",
                    "eslint/no-bitwise": "off",
                    "eslint/no-empty-function": "off",
                    "eslint/no-implicit-globals": "off",
                    "eslint/no-inline-comments": "off",
                    "import/first": "off",
                    "import/no-named-as-default-member": "off",
                    "react/globals": "off",
                    "react/immutability": "off",
                    "react/state-in-constructor": "off",
                    "typescript/class-literal-property-style": "off",
                    "typescript/no-explicit-any": "off",
                    "unicorn/consistent-function-scoping": "off",
                    "unicorn/import-style": "off",
                    "unicorn/no-await-expression-member": "off",
                    "unicorn/no-object-as-default-parameter": "off",
                },
            },
            {
                files: ["packages/backend/convex/**", "packages/backend/confect/**"],
                rules: {
                    "unicorn/filename-case": ["error", { case: "camelCase" }],
                    "unicorn/prefer-at": "off",
                },
            },
            {
                files: ["packages/backend/confect/**"],
                excludeFiles: ["packages/backend/confect/crons.ts"],
                rules: {
                    "no-restricted-imports": [
                        "error",
                        {
                            paths: [EFFECT_ROOT_IMPORT],
                            patterns: [
                                {
                                    group: ["**/_generated/refs"],
                                    message:
                                        "It loads every group's spec on each call. Name the groups you call with refsTo from lib/refsTo.",
                                },
                            ],
                        },
                    ],
                },
            },
            {
                files: ["packages/backend/confect/**/*.spec.ts"],
                plugins: ["vitest"],
                rules: {
                    "vitest/consistent-test-filename": "off",
                },
            },
            {
                files: ["apps/native/src/app/**"],
                rules: {
                    "unicorn/filename-case": "off",
                },
            },
            {
                files: ["apps/app/**"],
                rules: {
                    "no-restricted-imports": [
                        "error",
                        { paths: [EFFECT_ROOT_IMPORT], patterns: [REPLACED_KIT_IMPORTS, BARE_KIT_IMPORT] },
                    ],
                },
            },
            {
                files: ["apps/app/src/components/ui/**"],
                rules: {
                    "no-restricted-imports": [
                        "error",
                        { paths: [EFFECT_ROOT_IMPORT], patterns: [REPLACED_KIT_IMPORTS] },
                    ],
                },
            },
            {
                files: ["apps/app/src/**"],
                rules: {
                    "no-restricted-properties": [
                        "error",
                        {
                            message: "Use openTable from @/lib/ledger-db: TypeScript 7 types these rows as never.",
                            object: "db",
                            property: "collection",
                        },
                    ],
                    "outlayr/app-text-scale": "error",
                    // The compiler memoizes these files, so a manual memo would only add a second cache.
                    "outlayr/no-manual-memo": "error",
                    "outlayr/no-suspense-in-popup": "error",
                },
            },
            {
                files: ["apps/site/src/**"],
                rules: {
                    "tailwindcss/no-unknown-classes": [
                        "error",
                        { allowlist: ["ph-no-capture"], ignorePrefixes: ["ld-", "op-"] },
                    ],
                },
            },
            {
                // Email templates use their own class names in the head stylesheet for media queries.
                files: ["packages/email/src/**"],
                rules: {
                    "tailwindcss/no-conflicting-classes": "off",
                    "tailwindcss/no-contradicting-variants": "off",
                    "tailwindcss/no-deprecated-classes": "off",
                    "tailwindcss/no-duplicate-classes": "off",
                    "tailwindcss/no-unknown-classes": "off",
                    "tailwindcss/no-unnecessary-whitespace": "off",
                },
            },
            {
                files: ["apps/site/src/components/app-ui/canvas.tsx"],
                rules: {
                    "jsx-a11y/prefer-tag-over-role": "off",
                },
            },
            {
                // Frontmatter calls the copy hooks, which read the request and hold no state.
                files: ["apps/site/src/**/*.astro"],
                rules: {
                    "react-hooks/rules-of-hooks": "off",
                },
            },
            {
                files: ["apps/native/src/widgets/**"],
                rules: {
                    "unicorn/consistent-function-scoping": "off",
                },
            },
            {
                files: ["packages/money/src/uuid5.ts", "apps/native/src/domain/confetti.ts", "apps/site/src/lib/qr.ts"],
                rules: {
                    "no-bitwise": "off",
                },
            },
            {
                files: [NATIVE_SOURCE],
                rules: {
                    "no-restricted-imports": ["error", { paths: NATIVE_RESTRICTED_IMPORTS }],
                    "outlayr/bottom-sheet-background": "error",
                    "outlayr/editor-cta-busy": "error",
                    "outlayr/no-drizzle-transaction": "error",
                    "outlayr/no-hookless-use-function": "error",
                    "outlayr/no-manual-memo": "error",
                    "outlayr/swiftui-list-grounds": "error",
                    "outlayr/widget-module-scope": "error",
                    "react/todo": "error",
                },
            },
            {
                files: ["apps/native/src/domain/**"],
                excludeFiles: TEST_FILES,
                rules: {
                    "no-restricted-imports": [
                        "error",
                        {
                            patterns: DOMAIN_RESTRICTED_PATTERNS,
                            paths: NATIVE_RESTRICTED_IMPORTS,
                        },
                    ],
                },
            },
            {
                files: [
                    "apps/native/src/app/settings/**",
                    "apps/native/src/components/settings/**",
                    "apps/native/src/screens/categories/**",
                    "apps/native/src/screens/settings/**",
                ],
                excludeFiles: ["apps/native/src/screens/settings/index.tsx"],
                rules: {
                    "no-restricted-imports": [
                        "error",
                        {
                            paths: [
                                ...NATIVE_RESTRICTED_IMPORTS,
                                {
                                    importNames: ["Redirect", "useRouter"],
                                    message:
                                        "Use PageRedirect or usePageRouter from @/navigation/page-router: on a wide screen a page opens in the pane, not over it.",
                                    name: "expo-router",
                                },
                            ],
                        },
                    ],
                },
            },
            {
                files: ["apps/native/src/lib/app-icon.android.ts", "apps/native/src/navigation/stack-chrome.ts"],
                rules: {
                    "outlayr/no-hookless-use-function": "off",
                },
            },
            {
                files: HERMES_SOURCE,
                rules: {
                    "outlayr/no-hermes-unsupported-apis": "error",
                },
            },
            {
                files: ["apps/native/src/data/live-query.ts"],
                rules: {
                    "no-restricted-imports": [
                        "error",
                        { paths: [EFFECT_ROOT_IMPORT, HAPTICS_IMPORT, SECURE_STORE_IMPORT, ...ICON_BARREL_IMPORTS] },
                    ],
                },
            },
            {
                files: ["apps/native/src/lib/use-haptics.ts", "apps/native/src/lib/use-haptics.android.ts"],
                rules: {
                    "no-restricted-imports": [
                        "error",
                        { paths: [EFFECT_ROOT_IMPORT, LIVE_QUERY_IMPORT, SECURE_STORE_IMPORT, ...ICON_BARREL_IMPORTS] },
                    ],
                },
            },
            {
                files: ["apps/native/src/components/import-sheet/**"],
                rules: {
                    "no-restricted-imports": [
                        "error",
                        {
                            paths: [
                                ...NATIVE_RESTRICTED_IMPORTS,
                                {
                                    message:
                                        "Import steps navigate through the draft store; only import-sheet.tsx touches expo-router.",
                                    name: "expo-router",
                                },
                            ],
                        },
                    ],
                    "outlayr/no-sheet-repaint": "error",
                },
            },
            {
                files: ["apps/native/src/components/import-sheet/import-sheet.tsx"],
                rules: {
                    "no-restricted-imports": ["error", { paths: NATIVE_RESTRICTED_IMPORTS }],
                },
            },
            {
                files: [
                    "apps/native/src/lib/secure-storage.ts",
                    "apps/native/src/lib/cloud-runtime.ts",
                    "apps/native/src/lib/deletion-resume.test.ts",
                    "apps/native/src/lib/device-data-reset.test.ts",
                    "apps/native/src/lib/provider-revocation.test.ts",
                ],
                rules: {
                    "no-restricted-imports": [
                        "error",
                        { paths: NATIVE_RESTRICTED_IMPORTS.filter((entry) => entry !== SECURE_STORE_IMPORT) },
                    ],
                },
            },
            {
                files: [
                    "apps/native/src/{app,components,content,contexts,db,domain,hooks,navigation,screens,state,tour,widgets}/**/*.test.{ts,tsx}",
                ],
                rules: {
                    "no-restricted-imports": ["error", { paths: [...NATIVE_RESTRICTED_IMPORTS, RENDER_TEST_IMPORT] }],
                },
            },
            {
                files: ["apps/native/src/db/transaction.ts"],
                rules: {
                    "outlayr/no-drizzle-transaction": "off",
                },
            },
            {
                // Must stay after the import-sheet override so it wins there.
                files: NODE_SIDE_FILES,
                rules: {
                    "outlayr/app-text-scale": "off",
                    "outlayr/bottom-sheet-background": "off",
                    "outlayr/editor-cta-busy": "off",
                    "outlayr/no-drizzle-transaction": "off",
                    "outlayr/no-hermes-unsupported-apis": "off",
                    "outlayr/no-hookless-use-function": "off",
                    "outlayr/no-manual-memo": "off",
                    "outlayr/no-sheet-repaint": "off",
                    "outlayr/swiftui-list-grounds": "off",
                    "outlayr/prefer-effect-fn": "off",
                    "outlayr/prefer-schema-tagged-error": "off",
                    "outlayr/widget-module-scope": "off",
                },
            },
            {
                files: TEST_FILES,
                rules: {
                    "outlayr/no-polling-loop-in-tests": "error",
                    "outlayr/no-test-in-loop": "error",
                    "outlayr/no-test-timeout-or-retry": "error",
                },
            },
            {
                files: [
                    ...SHIPPED_SOURCE,
                    "apps/{files,logos,voice-relay}/src/**",
                    "packages/backend/{confect,convex}/**",
                ],
                excludeFiles: [...TEST_FILES, "**/_generated/**"],
                rules: { "no-console": ["error", { allow: ["warn", "error"] }] },
            },
            {
                files: SHIPPED_SOURCE,
                excludeFiles: TEST_FILES,
                rules: {
                    "outlayr/no-em-dash-copy": "error",
                    "outlayr/no-misread-copy": "error",
                    "outlayr/locked-rules": [
                        "error",
                        { rules: ["outlayr/locked-rules", "outlayr/no-manual-memo", "outlayr/no-react-effects"] },
                    ],
                    "outlayr/no-react-effects": "error",
                    "outlayr/no-raw-timers": "error",
                },
            },
            {
                files: ["apps/native/src/lib/lifecycle.ts", "packages/shared/src/lifecycle.ts"],
                rules: {
                    "outlayr/no-react-effects": "off",
                    "outlayr/no-raw-timers": "off",
                    // The named hooks pass the watched values on as the dependency list, a fixed tuple per call site.
                    "react/exhaustive-deps": "off",
                },
            },
            {
                files: ["**/*.live.test.ts"],
                rules: {
                    "outlayr/no-test-timeout-or-retry": "off",
                },
            },
            {
                files: ["apps/native/src/data/sync-engine-core.ts"],
                rules: {
                    "anti-slop/no-chained-type-assertions": "off",
                },
            },
            {
                files: ["packages/backend/confect/lib/providerLifecycle.ts"],
                rules: {
                    "anti-slop/no-unknown-returns": "off",
                },
            },
        ],
        options: {
            reportUnusedDisableDirectives: "error",
        },
        rules: {
            "anti-slop/no-array-filter-map": "off",
            "anti-slop/require-readable-spacing": "off",
            // An override keeps the base class's shape, so a fixed `get message()` cannot become static.
            "class-methods-use-this": ["error", { ignoreOverrideMethods: true }],
            complexity: ["error", { max: 35 }],
            eqeqeq: ["error", "always", { null: "ignore" }],
            "func-style": "off",
            "max-classes-per-file": "off",
            "no-eq-null": "off",
            "no-redeclare": "off",
            "no-use-before-define": ["error", { classes: false, functions: false, variables: false }],
            "node/global-require": "off",
            "no-restricted-imports": ["error", { paths: [EFFECT_ROOT_IMPORT] }],
            "one-var": ["error", "never"],
            "outlayr/no-effect-run-in-effect": "error",
            "outlayr/no-inline-schema-compile": "error",
            "outlayr/no-parallel-literal-union": "error",
            "outlayr/no-low-value-comments": "error",
            "outlayr/no-slop-comments": "error",
            "outlayr/prefer-catch-tags": "error",
            "outlayr/prefer-effect-fn": "error",
            "outlayr/prefer-schema-tagged-error": "error",
            "outlayr/require-suppression-reason": "error",
            "prefer-named-capture-group": "off",
            "promise/always-return": "off",
            "promise/avoid-new": "off",
            "promise/catch-or-return": ["error", { allowFinally: true }],
            "promise/prefer-await-to-callbacks": "off",
            "promise/prefer-await-to-then": "off",
            ...Object.fromEntries(REACT_COMPILER_RULES.map((rule) => [`react/${rule}`, "error"])),
            "react/exhaustive-deps": "warn",
            "react/function-component-definition": "off",
            "react/hook-use-state": "off",
            "react/jsx-handler-names": "off",
            "react/style-prop-object": "off",
            "react/todo": "off",
            "require-await": "off",
            "require-unicode-regexp": "off",
            "tailwindcss/no-conflicting-classes": "error",
            "tailwindcss/no-contradicting-variants": "error",
            "tailwindcss/no-deprecated-classes": "error",
            "tailwindcss/no-duplicate-classes": "error",
            "tailwindcss/no-unknown-classes": ["error", { allowlist: ["ph-no-capture"] }],
            "tailwindcss/no-unnecessary-whitespace": "error",
            "typescript/consistent-type-imports": ["error", { disallowTypeAnnotations: false }],
            "unicorn/catch-error-name": "off",
            "unicorn/no-array-reduce": "off",
            "unicorn/no-array-reverse": "off",
            "unicorn/no-array-sort": "off",
            "unicorn/no-useless-undefined": "off",
            "unicorn/prefer-module": "off",
            "unicorn/prefer-number-coercion": "off",
            "unicorn/prefer-set-has": "off",
            "unicorn/throw-new-error": "off",
        },
        settings: {
            tailwindcss: {
                entryPoint: [
                    { files: "apps/site/src/components/app-ui/**", use: "apps/native/global.css" },
                    { files: "apps/site/**", use: "apps/site/src/index.css" },
                    { files: "apps/app/**", use: "apps/app/src/index.css" },
                    { files: "packages/shared/**", use: "apps/site/src/index.css" },
                    { files: "**", use: "apps/native/global.css" },
                ],
            },
        },
    },
    staged: {
        "*.{js,jsx,mjs,cjs,ts,tsx,mts,cts,json,jsonc,css}": "vp check --fix",
    },
});
