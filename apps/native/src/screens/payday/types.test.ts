import * as Option from "effect/Option";
import { describe, expect, it } from "vite-plus/test";

import { decodePaydayPrefill, encodePaydayPrefill } from "./types";
import type { PaydayPrefill } from "./types";

const prefill: PaydayPrefill = {
    accountId: "checking",
    amount: 1200,
    categoryId: null,
    currency: "USD",
    name: "Acme Payroll",
    next: Date.UTC(2026, 8, 15, 12),
    pattern: { days: [15, 31], kind: "twice" },
};

const decode = (raw: unknown) => Option.getOrNull(decodePaydayPrefill(raw));

describe("PaydayPrefill", () => {
    it("round-trips a valid prefill", () => {
        expect(decode(encodePaydayPrefill(prefill))).toStrictEqual(prefill);
    });

    it("returns none for malformed or out-of-range payloads", () => {
        expect(decode("not json")).toBeNull();
        expect(decode(JSON.stringify({ ...prefill, amount: 0 }))).toBeNull();
        expect(decode(JSON.stringify({ ...prefill, next: 1e20 }))).toBeNull();
        expect(decode(JSON.stringify({ ...prefill, pattern: { days: [15, 15], kind: "twice" } }))).toBeNull();
        expect(decode(JSON.stringify({ ...prefill, pattern: { day: 32, kind: "monthly" } }))).toBeNull();
        expect(decode(JSON.stringify({ ...prefill, pattern: { kind: "weekly", weekday: 7 } }))).toBeNull();
    });
});
