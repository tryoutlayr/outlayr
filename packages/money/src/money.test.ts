import * as Effect from "effect/Effect";
import { describe, expect, it } from "vite-plus/test";

import { assertFiniteNumber } from "./assert";
import { MoneyValidationError } from "./errors";
import { makeRateLookup } from "./fixtures";
import { resolveEntryRate } from "./rates";

const FINITE_PATTERN = /amountUSD must be a finite number/;
const RESOLVED_RATE_POSITIVE_PATTERN = /Resolved official rate for VES on .* must be a positive number/;

describe("finite / epoch assertions", () => {
    it("throws MoneyValidationError for non-finite numbers", () => {
        expect(() => assertFiniteNumber(Number.NaN, "amountUSD")).toThrow(MoneyValidationError);
        expect(() => assertFiniteNumber(Number.POSITIVE_INFINITY, "amountUSD")).toThrow(FINITE_PATTERN);
    });
});

describe(resolveEntryRate, () => {
    it("rejects a resolved market rate that is zero or negative (S1)", async () => {
        const badLookup = makeRateLookup([{ date: "2026-06-01", quote: "VES", rate: 0, rateType: "official" }]);
        await expect(
            Effect.runPromise(resolveEntryRate(badLookup, "VES", "official", undefined, "2026-06-30"))
        ).rejects.toThrow(RESOLVED_RATE_POSITIVE_PATTERN);
    });
});
