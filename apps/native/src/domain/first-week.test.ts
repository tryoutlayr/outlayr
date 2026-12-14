import { describe, expect, it } from "vite-plus/test";

import { firstWeekOf } from "./first-week";

const at = (day: number, hour = 12) => new Date(2026, 11, day, hour).getTime();
const entry = (date: number, categoryId: string | null = "food") => ({ categoryId, date });

describe("firstWeekOf", () => {
    const week = [at(1), at(1, 20), at(2), at(4), at(6, 23)].map((date) => entry(date));

    it("shows from the seventh day through the fourteenth, counting the first entry's day as day one", () => {
        expect(firstWeekOf(at(1), week, at(6, 23))).toBeNull();
        expect(firstWeekOf(at(1), week, at(7, 0))).toStrictEqual({ categories: 1, days: 4, entries: 5 });
        expect(firstWeekOf(at(1), week, at(14, 23))).not.toBeNull();
        expect(firstWeekOf(at(1), week, at(15, 0))).toBeNull();
    });

    it("counts only the first seven days, however late the card shows", () => {
        const later = [...week, entry(at(7, 23)), entry(at(8, 0), "rent"), entry(at(12), "rent")];
        expect(firstWeekOf(at(1), later, at(14))).toStrictEqual({ categories: 1, days: 5, entries: 6 });
    });

    it("counts days by the owner's local calendar, so a late-night entry is its own day", () => {
        const late = [at(1, 23), at(2, 0), at(2, 1), at(3, 23), at(3, 23)].map((date) => entry(date));
        expect(firstWeekOf(at(1, 23), late, at(8))?.days).toBe(3);
    });

    it("needs five entries on three days", () => {
        expect(firstWeekOf(at(1), week.slice(0, 4), at(8))).toBeNull();
        expect(
            firstWeekOf(
                at(1),
                [at(1), at(1), at(1), at(2), at(2)].map((date) => entry(date)),
                at(8)
            )
        ).toBeNull();
    });
});
