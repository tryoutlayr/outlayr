import { describe, expect, it } from "vite-plus/test";

import { proSetupReminders } from "./pro-setup";

const EVENING = { hour: 19, minute: 0 };

// Local wall-clock parts, so the expectations hold in any time zone.
const parts = (date: Date) => [date.getFullYear(), date.getMonth(), date.getDate(), date.getHours(), date.getMinutes()];

describe("pro setup reminders", () => {
    it("lands the day 3 reminder at the chosen time three calendar days later, even from late evening", () => {
        const startedAt = new Date(2026, 4, 10, 23, 30).getTime();

        const [first] = proSetupReminders({ now: startedAt, open: "sync", startedAt, time: EVENING });

        expect(parts(first?.fireAt ?? new Date(0))).toStrictEqual([2026, 4, 13, 19, 0]);
        expect(first?.day).toBe(3);
    });

    it("drops a fire time that already went by", () => {
        const startedAt = new Date(2026, 4, 10, 23, 30).getTime();
        const now = new Date(2026, 4, 14, 12, 0).getTime();

        const reminders = proSetupReminders({ now, open: "autolog", startedAt, time: EVENING });

        expect(reminders.map(({ day }) => day)).toStrictEqual([7]);
    });

    it("schedules nothing once the setup window has passed", () => {
        const startedAt = new Date(2026, 4, 10, 23, 30).getTime();
        const now = startedAt + 8 * 86_400_000 + 1;

        expect(proSetupReminders({ now, open: "sync", startedAt, time: EVENING })).toStrictEqual([]);
    });
});
