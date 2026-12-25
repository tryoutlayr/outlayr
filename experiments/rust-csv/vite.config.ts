import { fileURLToPath } from "node:url";

import { defineConfig } from "vite-plus";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const READER = at("../../packages/money/src/csv-read.ts");

// `--mode wasm` or `--mode tuned` runs the money package's own CSV suites with only `parseCsv` swapped.
export default defineConfig(({ mode }) => ({
    plugins:
        mode === "wasm" || mode === "tuned"
            ? [
                  {
                      enforce: "pre" as const,
                      load: (id: string) =>
                          id === "\0swapped-reader"
                              ? `export * from ${JSON.stringify(READER)};\nexport { parseCsv } from ${JSON.stringify(at(`js/csv-${mode}.ts`))};`
                              : null,
                      name: "swap-parse-csv",
                      resolveId: (source: string, importer?: string) =>
                          source === "./csv-read" && importer?.includes("/packages/money/src/")
                              ? "\0swapped-reader"
                              : null,
                  },
              ]
            : [],
    resolve: { alias: { "fast-check": at("../../packages/money/node_modules/fast-check") } },
    root: at("../.."),
    // Not named *.test.ts: a plain `vp test` at the root would find it without the Wasm build or this alias.
    test: {
        include:
            mode === "wasm" || mode === "tuned"
                ? ["packages/money/src/csv*.test.ts"]
                : ["experiments/rust-csv/js/equivalence.check.ts"],
    },
}));
