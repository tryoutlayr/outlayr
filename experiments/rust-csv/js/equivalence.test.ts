import * as fc from "fast-check";
import { expect, it } from "vite-plus/test";

import { parseCsv } from "../../../packages/money/src/csv-read";
import { parseCsv as parseTuned } from "./csv-tuned";
import { parseCsv as parseWasm } from "./csv-wasm";

// Mostly syntax, so malformed quoting, blank rows and stray line breaks come up in nearly every run.
const csvText = fc.string({
    maxLength: 40,
    unit: fc.constantFrom('"', '"', ",", ",", "\n", "\r", "a", " ", "é", "😀", "\uD800", "\uDC00", "\uFEFF", "\0"),
});

it.each([
    ["wasm", parseWasm],
    ["tuned TypeScript", parseTuned],
])("%s reads any text exactly as csv-read.ts does", (_name, parse) => {
    fc.assert(
        fc.property(csvText, (text) => {
            // toStrictEqual on every run takes 20 s; JSON escapes a lone surrogate, so it still tells them apart.
            if (JSON.stringify(parse(text)) !== JSON.stringify(parseCsv(text))) {
                expect(parse(text)).toStrictEqual(parseCsv(text));
            }
        }),
        { numRuns: 50_000 }
    );
});
