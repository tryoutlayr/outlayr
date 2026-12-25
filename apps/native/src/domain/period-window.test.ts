import { expect, test } from "vite-plus/test";

import { probeIn } from "./dst-probe";
import { previousPeriodWindow } from "./period-window";

const inNewYork = (kind: string, ...args: number[]): string => probeIn("America/New_York", [kind, ...args.map(String)]);

test("keeps last period's clock time across the March DST change", () => {
    // Wednesday 13 March 2024 15:30, in the week that started Sunday 10 March before the clocks moved.
    expect(inNewYork("previous-week", 2024, 2, 10, 0, 0, 2024, 2, 13, 15, 30)).toBe("[[2,3,0,0],[2,6,15,30]]");
    expect(inNewYork("previous-day", 2024, 2, 11, 0, 0, 2024, 2, 11, 15, 30)).toBe("[[2,10,0,0],[2,10,15,30]]");
});

test("compares 29 February with the last day of last February", () => {
    const window = previousPeriodWindow("year", new Date(2024, 0, 1), new Date(2024, 1, 29, 12));

    expect(window.end).toStrictEqual(new Date(2023, 1, 28, 12));
});
