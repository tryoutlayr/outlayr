import { namedZone, zonedCalendar } from "@outlayr/money/zoned-calendar";
import { describe, expect, it } from "vite-plus/test";

import { monthGrid } from "./month-grid";

const newYork = namedZone("America/New_York");
const santiago = namedZone("America/Santiago");
if (!newYork || !santiago) {
    throw new Error("missing New York or Santiago zone");
}

describe("monthGrid", () => {
    it("keeps every day once across a clock change", () => {
        const cases: readonly (readonly [typeof newYork, Date, number])[] = [
            [newYork, new Date("2026-03-15T12:00:00Z"), 31],
            [newYork, new Date("2026-11-15T12:00:00Z"), 30],
            [santiago, new Date("2026-09-15T12:00:00Z"), 30],
        ];
        for (const [zone, month, lastDay] of cases) {
            const calendar = zonedCalendar(zone);
            const grid = monthGrid(month, 2, zone);
            expect(grid.every((row) => row.length === 7 && row.some((cell) => cell !== null))).toBe(true);
            const days = grid.flat().filter((cell): cell is Date => cell !== null);
            expect(days.map((day) => calendar.parts(day.getTime()).date)).toStrictEqual(
                Array.from({ length: lastDay }, (_, index) => index + 1)
            );
            expect(new Set(days.map((day) => calendar.dayKey(day.getTime()))).size).toBe(lastDay);
            expect(days.every((day) => calendar.startOfDay(day).getTime() === day.getTime())).toBe(true);
        }
    });

    it("starts the week on the requested weekday", () => {
        const calendar = zonedCalendar(newYork);
        const june = new Date("2026-06-15T12:00:00Z");
        const sundayFirst = monthGrid(june, 1, newYork);
        const mondayFirst = monthGrid(june, 2, newYork);

        expect(sundayFirst[0]?.[0]).toBeNull();
        expect(sundayFirst[0]?.[1]).toStrictEqual(calendar.at(2026, 5, 1));
        expect(mondayFirst[0]?.[0]).toStrictEqual(calendar.at(2026, 5, 1));
        expect(mondayFirst[0]?.[6]).toStrictEqual(calendar.at(2026, 5, 7));
    });
});
