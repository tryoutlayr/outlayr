import { namedZone } from "@outlayr/money/zoned-calendar";
import { describe, expect, it } from "vite-plus/test";

import { logTipFor } from "./log-tips";

const at = (day: number, hour = 12) => new Date(2026, 11, day, hour).getTime();
const base = { autologOn: false, canDictate: true, done: [], firstDictated: false };

describe("logTipFor", () => {
    it("picks each day's tip and stops after the second day", () => {
        const startedAt = at(10);
        expect(logTipFor({ ...base, startedAt, nowMs: at(10, 23) })).toBe("voice");
        expect(logTipFor({ ...base, startedAt, nowMs: at(11, 0) })).toBe("autolog");
        expect(logTipFor({ ...base, startedAt, nowMs: at(12, 23) })).toBe("balance_check");
        expect(logTipFor({ ...base, startedAt, nowMs: at(13, 0) })).toBeNull();
    });

    it("skips a tip that is done or already handled", () => {
        const startedAt = at(10);
        expect(logTipFor({ ...base, done: ["voice"], startedAt, nowMs: at(10) })).toBeNull();
        expect(logTipFor({ ...base, firstDictated: true, startedAt, nowMs: at(10) })).toBeNull();
        expect(logTipFor({ ...base, autologOn: true, startedAt, nowMs: at(11) })).toBeNull();
    });

    it("counts calendar days in the passed zone, not UTC or another zone", () => {
        const startMs = Date.UTC(2026, 0, 10, 4, 30);
        const nowMs = Date.UTC(2026, 0, 10, 14, 0);
        const newYork = namedZone("America/New_York");
        const madrid = namedZone("Europe/Madrid");
        expect.assert(newYork);
        expect.assert(madrid);
        expect(logTipFor({ ...base, startedAt: startMs, nowMs, zone: newYork })).toBe("autolog");
        expect(logTipFor({ ...base, startedAt: startMs, nowMs, zone: madrid })).toBe("voice");
    });

    it("never offers a tip seven days after the start", () => {
        const startedAt = at(1);
        expect(logTipFor({ ...base, startedAt, nowMs: startedAt + 7 * 86_400_000 })).toBeNull();
    });
});
