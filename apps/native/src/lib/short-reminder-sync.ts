import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";

import { Meta } from "@/data/app-meta-core";
import type { Database } from "@/db/client";
import { reminderReconcile, SHORT_REMINDER_ID } from "@/domain/reminder";
import { shortFireAt, shortIdentity, shortNotice } from "@/domain/short-reminder";
import type { Shortage } from "@/domain/short-reminder";
import { runtimeLanguage } from "@/i18n/runtime";

import { readReminderTime } from "./reminder-sync";
import { Reminders } from "./reminders";

/** The switch whose own text promises this warning. */
export function shortAlertsOn(db: Database) {
    return Meta.getSync(db, "installmentReminders");
}

const inFlight = Semaphore.makeUnsafe(1);

export const syncShortReminder = Effect.fn("ShortReminderSync.sync")(
    function* syncShortReminder(db: Database, shortage: Shortage | null) {
        const reminders = yield* Reminders;
        const permission = yield* reminders.permission();
        const enabled = shortAlertsOn(db);
        if (enabled && permission === "unknown") {
            return;
        }
        const previous = yield* Meta.get(db, "shortReminders");
        const now = yield* DateTime.nowAsDate;
        const today = zonedCalendar(DEVICE_ZONE).dayKey(now.getTime());
        // The first negative row can switch from A to B and back before either bill comes due.
        const fired = previous.filter((entry) => entry.fireAt <= now.getTime() && entry.day >= today);
        if (shortage && reminderReconcile(enabled, permission) === "schedule") {
            const { bill, day } = shortIdentity(shortage);
            const sent = fired.some((entry) => entry.bill === bill && entry.day === day);
            const fireAt = shortFireAt(shortage.row.date, now, yield* readReminderTime(db), shortage.zone);
            const dismissed = yield* Meta.get(db, "oriTodayDismissed");
            if (fireAt && !sent && !dismissed.some((item) => item.key === "short" && item.until > fireAt.getTime())) {
                const hidden = yield* Meta.get(db, "hideAmounts");
                yield* reminders.schedule(shortNotice(shortage, fireAt, hidden, runtimeLanguage()));
                yield* Meta.set(db, "shortReminders", [...fired, { bill, day, fireAt: fireAt.getTime() }]);
                return;
            }
        }
        yield* reminders.cancel([SHORT_REMINDER_ID]);
        if (previous.length !== fired.length) {
            yield* Meta.set(db, "shortReminders", fired);
        }
    },
    (effect) => effect.pipe(Effect.uninterruptible, inFlight.withPermits(1))
);
