import { writeFileSync } from "node:fs";

import { buildCatalog, buildCurrencyNames } from "./lib/build-catalog.mts";

const OUTPUT = new URL("../src/catalog.generated.ts", import.meta.url);

const NAMES_OUTPUT = new URL("../src/currency-names.generated.ts", import.meta.url);

const NAMES_HEADER = `// GENERATED FILE — DO NOT EDIT BY HAND.
// Run \`vp run --filter @outlayr/money generate:catalog\` to regenerate.
// CLDR's currency names (cldr-numbers-full) and scripts/overrides.json. Apart from the catalog so that only an app
// whose engine has no \`Intl.DisplayNames\` carries them.

import type { PickableCode } from "./catalog.generated";
`;

const HEADER = `// GENERATED FILE — DO NOT EDIT BY HAND.
// Run \`vp run --filter @outlayr/money generate:catalog\` to regenerate.
// Source: scripts/provider-codes.json (Frankfurter USD-base blend + cotizave
// VES) overlaid with CLDR (cldr-numbers-full names/symbols, cldr-core
// fraction digits) and scripts/overrides.json; pegged stablecoins come from
// the overrides too. A drift test in src/catalog.generated.test.ts fails if
// this file diverges from the generator.
`;

function serializeCodes(pickableCodes) {
    const lines = pickableCodes.map((code) => `  ${JSON.stringify(code)},`).join("\n");
    return `export const PICKABLE_CURRENCY_CODES = [\n${lines}\n] as const;`;
}

function serializeDecimals(pickableCodes, decimalsByCode) {
    const lines = pickableCodes.map((code) => `  ${code}: ${decimalsByCode[code]},`).join("\n");
    return `export const CURRENCY_DECIMALS: Record<PickableCode, 0 | 2 | 3 | 6> = {\n${lines}\n};`;
}

function serializeMeta(pickableCodes, metaByCode) {
    const lines = pickableCodes
        .map((code) => {
            const { name, symbol } = metaByCode[code];
            return `  ${code}: { name: ${JSON.stringify(name)}, symbol: ${JSON.stringify(symbol)} },`;
        })
        .join("\n");
    return `export const CURRENCY_META: Record<\n  PickableCode,\n  { name: string; symbol: string }\n> = {\n${lines}\n};`;
}

const { codes, decimals, meta } = buildCatalog();

const body = [
    HEADER,
    serializeCodes(codes),
    "/** A currency a user may pick as their display/default currency. */",
    "export type PickableCode = (typeof PICKABLE_CURRENCY_CODES)[number];",
    serializeDecimals(codes, decimals),
    serializeMeta(codes, meta),
].join("\n\n");

writeFileSync(OUTPUT, `${body}\n`);
process.stdout.write(`Wrote ${codes.length} currencies to src/catalog.generated.ts\n`);

function serializeNames(namesByLanguage) {
    const languages = Object.entries(namesByLanguage).map(([language, names]) => {
        const lines = Object.entries(names).map(([code, name]) => `    ${code}: ${JSON.stringify(name)},`);
        return `  ${JSON.stringify(language)}: {\n${lines.join("\n")}\n  },`;
    });
    return `export const CURRENCY_NAMES = {\n${languages.join("\n")}\n} satisfies Record<string, Record<PickableCode, string>>;`;
}

writeFileSync(NAMES_OUTPUT, `${NAMES_HEADER}\n${serializeNames(buildCurrencyNames())}\n`);
