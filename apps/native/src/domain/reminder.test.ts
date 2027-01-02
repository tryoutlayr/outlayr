import { namedZone, zonedCalendar } from "@outlayr/money/zoned-calendar";
import { describe, expect, it } from "vite-plus/test";

import {
    clampTimeOfDay,
    dailyReminderNotices,
    enableReminderStep,
    reminderReconcile,
    secondEntryNudge,
    weeklyRecapNotice,
} from "./reminder";
import type { WeekRecap } from "./week-recap";

describe("reminder time", () => {
    it("clamps a stored time that could never fire", () => {
        expect(clampTimeOfDay(25, 70)).toStrictEqual({ hour: 23, minute: 59 });
        expect(clampTimeOfDay(-3, -1)).toStrictEqual({ hour: 0, minute: 0 });
        expect(clampTimeOfDay(9.7, 30.2)).toStrictEqual({ hour: 9, minute: 30 });
        expect(clampTimeOfDay(Number.NaN, Number.NaN)).toStrictEqual({
            hour: 8,
            minute: 0,
        });
    });
});

describe("turning reminders on", () => {
    it("sends a denied user to iOS Settings, the only place that can undo it", () => {
        expect(enableReminderStep("denied")).toBe("open-settings");
    });
});

describe("reconciling a stored setting against iOS", () => {
    it("turns the setting off when the permission was revoked outside the app", () => {
        expect(reminderReconcile(true, "denied")).toBe("disable");
        expect(reminderReconcile(true, "undetermined")).toBe("disable");
    });

    it("does nothing when the permission could not be read at all", () => {
        expect(reminderReconcile(true, "unknown")).toBe("none");
    });
});

describe("daily reminder", () => {
    const tuesdayNight = new Date(2026, 9, 13, 21, 0);
    const mercadona = {
        amount: 12.4,
        category: "Groceries",
        currency: "EUR",
        date: new Date(2026, 9, 13, 13, 5),
        income: false,
        note: "Mercadona",
    };
    const plan = (overrides: Partial<Parameters<typeof dailyReminderNotices>[0]>) =>
        dailyReminderNotices({
            hideAmounts: false,
            language: "en",
            last: mercadona,
            now: tuesdayNight,
            time: { hour: 20, minute: 0 },
            ...overrides,
        });

    it("stays quiet on the day something was logged, then names the gap", () => {
        const notices = plan({});

        expect(notices.map((notice) => notice.fireAt)).toStrictEqual(
            [14, 15, 16, 17, 18, 19].map((day) => new Date(2026, 9, day, 20, 0))
        );
        expect(notices.slice(0, 2).map(({ title, body }) => [title, body])).toStrictEqual([
            ["Nothing logged today", "Last: Mercadona €12.40, yesterday."],
            ["Nothing logged since Tuesday", "Last: Mercadona €12.40. Tap to catch up."],
        ]);
        expect(notices[0]?.data).toStrictEqual({ kind: "daily", open: "create" });
    });

    it("asks a morning reminder about the day before and dates the tap to it", () => {
        const [first] = plan({ time: { hour: 8, minute: 0 } });

        expect(first).toStrictEqual({
            body: "Last: Mercadona €12.40, Tuesday.",
            data: { date: String(new Date(2026, 9, 14, 8, 0).getTime()), kind: "daily", open: "create" },
            fireAt: new Date(2026, 9, 15, 8, 0),
            id: `outlayr.daily-reminder.${new Date(2026, 9, 15).getTime()}`,
            title: "Nothing logged yesterday",
        });
    });

    it("offers the no-spend screen only to an evening reminder, since a morning one asks about yesterday", () => {
        expect(plan({ last: null })[0]?.data).toStrictEqual({ kind: "first_expense", open: "create" });
        expect(plan({ last: null, time: { hour: 8, minute: 0 } })[0]?.data).toStrictEqual({
            kind: "daily",
            open: "create",
        });
    });

    it("skips a day confirmed as nothing spent, and counts the silence from it", () => {
        const evening = plan({ nothingSpent: ["2026-10-14"] });
        expect(evening.map(({ fireAt, title }) => [fireAt.getDate(), title]).slice(0, 2)).toStrictEqual([
            [15, "Nothing logged today"],
            [16, "Nothing logged since Wednesday"],
        ]);

        const morning = plan({ nothingSpent: ["2026-10-14"], time: { hour: 8, minute: 0 } });
        expect(morning[0]?.fireAt).toStrictEqual(new Date(2026, 9, 16, 8, 0));
    });

    it("matches a confirmed day in the ledger's zone while the phone is in another", () => {
        // 20:00 on the phone is already the 15th, or still the 14th, somewhere.
        const ahead = namedZone("Pacific/Kiritimati");
        const behind = namedZone("Pacific/Pago_Pago");
        if (ahead === null || behind === null) {
            throw new Error("zones missing");
        }
        const fireAt = new Date(2026, 9, 14, 20, 0);
        for (const ledgerZone of [ahead, behind]) {
            const key = zonedCalendar(ledgerZone).dayKey(fireAt.getTime());
            expect(plan({ ledgerZone, nothingSpent: [key] })[0]?.fireAt).toStrictEqual(new Date(2026, 9, 15, 20, 0));
        }
    });

    it("names the last accounted day by the ledger's calendar, not the phone's", () => {
        const ledgerZone = namedZone("Pacific/Kiritimati");
        if (ledgerZone === null) {
            throw new Error("zone missing");
        }
        // Wednesday 20:00 on the phone is Thursday the 15th in the ledger, with Tuesday confirmed and Wednesday open.
        const last = { ...mercadona, date: new Date(2026, 9, 12, 2, 0) };
        expect(plan({ last, ledgerZone, nothingSpent: ["2026-10-13"] })[0]).toMatchObject({
            fireAt: new Date(2026, 9, 14, 20, 0),
            title: "Nothing logged since Tuesday",
        });
    });

    it("goes quiet once a weekday name would point back at the same weekday", () => {
        expect(plan({ last: { ...mercadona, date: new Date(2026, 9, 7, 9, 0) } })).toStrictEqual([]);
    });

    it("drops the amount while amounts are hidden", () => {
        expect(plan({ hideAmounts: true })[0]?.body).toBe("Last: Mercadona, yesterday.");
    });

    it("asks for a second entry the evening after the first, then returns to the daily copy", () => {
        const notices = plan({ secondEntryAfter: mercadona.date });

        expect(notices[0]).toStrictEqual({
            body: "Yesterday was Mercadona €12.40. Tap to add today's.",
            data: { kind: "second_entry", open: "create" },
            fireAt: new Date(2026, 9, 14, 20, 0),
            id: `outlayr.daily-reminder.${new Date(2026, 9, 14).getTime()}`,
            title: "What did you spend today?",
        });
        expect(notices[1]).toMatchObject({
            body: "Last: Mercadona €12.40. Tap to catch up.",
            data: { kind: "daily", open: "create" },
            title: "Nothing logged since Tuesday",
        });
        expect(notices.filter(({ data }) => data.kind === "second_entry")).toHaveLength(1);
    });
});

describe("weekly recap", () => {
    const weekStart = new Date(2026, 9, 12);
    const base: WeekRecap = {
        daily: [0, 0, 0, 0, 0, 0, 0],
        days: [false, false, false, false, false, false, false],
        daysLogged: 0,
        entries: 0,
        exact: true,
        movers: [],
        priorEntries: 0,
        priorSpent: 0,
        quiet: true,
        spent: 0,
        spentChange: null,
        start: weekStart,
        topCategory: null,
    };
    const weekly = (overrides: Partial<WeekRecap> = {}, hideAmounts = false) =>
        weeklyRecapNotice({
            currency: "EUR",
            hideAmounts,
            language: "en",
            recap: { ...base, quiet: !overrides.entries && !overrides.spent, ...overrides },
            time: { hour: 20, minute: 0 },
            week: weekStart,
        });

    it("closes the week with its total, its leader and the comparison", () => {
        expect(
            weekly({
                entries: 3,
                priorEntries: 2,
                priorSpent: 120,
                spent: 100,
                topCategory: { amount: 80, name: "Groceries" },
            })
        ).toStrictEqual({
            body: "Groceries led at €80.00. €20.00 less than the week before.",
            data: { kind: "weekly_recap", open: "week_recap", week: "2026-10-12" },
            fireAt: new Date(2026, 9, 19, 20, 0),
            id: "outlayr.weekly-recap.2026-10-12",
            title: "Your week: €100.00",
        });
    });

    it("names no total, leader or change when the week leaves an unconverted amount out", () => {
        const notice = weekly({
            entries: 3,
            exact: false,
            priorEntries: 2,
            priorSpent: 120,
            spent: 100,
            topCategory: { amount: 80, name: "Groceries" },
        });
        expect([notice?.title, notice?.body]).toStrictEqual(["Your week is ready", "See how it went and what moved."]);
    });

    it("skips the comparison on a first week or an unchanged total", () => {
        const leader = { amount: 80, name: "Groceries" };

        expect(weekly({ entries: 1, spent: 100, topCategory: leader })?.body).toBe("Groceries led at €80.00.");
        const dust = { amount: 0.3, name: "Groceries" };
        expect(
            weekly({ entries: 2, priorEntries: 1, priorSpent: 0.3, spent: 0.1 + 0.2, topCategory: dust })?.body
        ).toBe("Groceries led at €0.30.");
    });

    it("returns null when neither week has an entry", () => {
        expect(weekly({ entries: 0, priorEntries: 0 })).toBeNull();
    });

    it("is not quiet when only an installment was counted", () => {
        const notice = weekly({ entries: 0, spent: 25, topCategory: { amount: 25, name: "Tech" } });
        expect(notice?.title).toBe("Your week: €25.00");
    });

    it("keeps every amount out of a hidden week", () => {
        const notice = weekly(
            {
                entries: 3,
                priorEntries: 2,
                priorSpent: 100,
                spent: 123.45,
                topCategory: { amount: 80, name: "Groceries" },
            },
            true
        );

        expect(notice).toMatchObject({
            body: "Groceries led, and you spent more than the week before.",
            title: "Your week is ready",
        });
        expect(`${notice?.title} ${notice?.body}`).not.toMatch(/€/u);
    });
});

describe("second entry nudge", () => {
    const savedAt = new Date(2026, 9, 13, 23, 30).getTime();

    it("keeps the nudge through the next day while the onboarding entry is the only one", () => {
        expect(secondEntryNudge({ armedAt: 0, entries: 1, now: new Date(2026, 9, 14, 21, 0), savedAt })).toStrictEqual(
            new Date(savedAt)
        );
    });

    it("drops it once the armed slot has passed, so a later reminder time can't deliver it twice", () => {
        const armedAt = new Date(2026, 9, 14, 20, 0).getTime();

        expect(secondEntryNudge({ armedAt, entries: 1, now: new Date(2026, 9, 14, 19, 59), savedAt })).not.toBeNull();
        expect(secondEntryNudge({ armedAt, entries: 1, now: new Date(2026, 9, 14, 20, 0), savedAt })).toBeNull();
    });

    it("drops it once the day after the first entry is over", () => {
        expect(secondEntryNudge({ armedAt: 0, entries: 1, now: new Date(2026, 9, 15, 0, 0), savedAt })).toBeNull();
    });
});
