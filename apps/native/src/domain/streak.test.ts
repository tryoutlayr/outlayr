import { describe, expect, it } from "vite-plus/test";

import { streakLabel, streakOf } from "./streak";

/** One character a day: `x` an entry, `n` nothing spent, `.` missed. The last one is today. */
function streak(days: string) {
    const at = (mark: string) => [...days].flatMap((day, index) => (day === mark ? [index] : []));
    return streakOf({ entryDays: at("x"), nothingDays: at("n"), today: days.length - 1 });
}

describe("streakOf", () => {
    it("counts a covered day once a later day counts", () => {
        expect(streak("xnxx.xnxx")).toMatchObject({ covered: new Set([4]), current: 9, since: 0 });
    });

    it("ends on two missed days in a row, and covers neither", () => {
        expect(streak("xxxxx..x")).toMatchObject({ best: 5, covered: new Set(), current: 1, since: 7 });
    });

    it("covers one missed day in any seven, so a second within them ends the streak", () => {
        expect(streak("xx.xxxxx.xx")).toMatchObject({ best: 8, current: 2 });
        expect(streak("xx.xxxxxx.xx")).toMatchObject({ covered: new Set([2, 9]), current: 12 });
    });

    it("keeps the count through an empty today, and through one missed day that can still be covered", () => {
        expect(streak("xxx.")).toMatchObject({ current: 3, today: "open" });
        expect(streak("xxx..")).toMatchObject({ covered: new Set(), current: 3 });
        expect(streak("xxx...")).toMatchObject({ best: 3, current: 0, since: null });
        // The day before was already covered this week, so this one can't be.
        expect(streak("x.xx..")).toMatchObject({ best: 4, current: 0 });
    });

    it("is repaired by an entry that arrives late", () => {
        expect(streak("xxxx..xx").current).toBe(2);
        expect(streak("xxxxx.xx").current).toBe(8);
    });

    it("leaves out days after today", () => {
        expect(streakOf({ entryDays: [1, 2, 5], nothingDays: [4], today: 2 })).toMatchObject({ best: 2, current: 2 });
    });

    it("calls a record only on the day an earlier best is passed", () => {
        expect(streak("xxx").record).toBe(false);
        expect(streak("xxx..xxx").record).toBe(false);
        expect(streak("xxx..xxxx").record).toBe(true);
        expect(streak("xxx..xxxx.").record).toBe(true);
        expect(streak("xxx..xxxxx").record).toBe(false);
        // A covered day takes the total from 3 to 5 at once.
        expect(streak("xxxx..xxx.x").record).toBe(true);
    });
});

describe("streakLabel", () => {
    it("names the best only on a first day after a streak, and alone when none is running", () => {
        expect(streakLabel(streak("x"))).toStrictEqual({ count: 1, kind: "running" });
        expect(streakLabel(streak("xxx..x"))).toStrictEqual({ best: 3, count: 1, kind: "fresh" });
        expect(streakLabel(streak("xxxx..xx"))).toStrictEqual({ count: 2, kind: "running" });
        expect(streakLabel(streak("xxx..."))).toStrictEqual({ count: 3, kind: "best" });
        expect(streakLabel(streak("..."))).toBeNull();
    });
});
