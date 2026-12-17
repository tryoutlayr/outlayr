import { expect, test } from "vite-plus/test";

import { retryDeadline, retryWait, testCooldown, testCooldownUntil } from "./recovery";

test("formats retry delays in minutes and seconds without an hour unit", () => {
    expect(retryWait(504)).toEqual({ count: 1, unit: "seconds" });
    expect(retryWait(59_001)).toEqual({ count: 60, unit: "seconds" });
    expect(retryWait(60_000)).toEqual({ count: 1, unit: "minutes" });
    expect(retryWait(61_000)).toEqual({ count: 2, unit: "minutes" });
    expect(retryWait(60 * 60_000)).toEqual({ count: 60, unit: "minutes" });
    expect(retryWait(undefined)).toEqual({ unit: "shortly" });
    expect(retryWait(0)).toEqual({ unit: "shortly" });
});

test("computes the retry deadline from the reported delay", () => {
    expect(retryDeadline(504, 1000)).toBe(1504);
    expect(retryDeadline(undefined, 1000)).toBeNull();
    expect(retryDeadline(0, 1000)).toBeNull();
});

test("derives the webhook test cooldown from testedAt", () => {
    const testedAt = 100_000;
    expect(testCooldownUntil(testedAt, 60_000)).toBe(160_000);
    expect(testCooldownUntil(undefined, 60_000)).toBeNull();
    expect(testCooldown(testedAt, 60_000, 100_000)).toEqual({
        until: 160_000,
        wait: { count: 1, unit: "minutes" },
    });
    expect(testCooldown(testedAt, 60_000, 130_000)).toEqual({
        until: 160_000,
        wait: { count: 30, unit: "seconds" },
    });
    expect(testCooldown(testedAt, 60_000, 160_000)).toBeNull();
});
