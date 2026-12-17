import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";
import { Platform } from "react-native";

import { Meta } from "@/data/app-meta-core";
import type { Database } from "@/db/client";
import type { LastWalletEntry, NotificationText } from "@/domain/meta-values";
import { proSetupReminders } from "@/domain/pro-setup";
import { CATALOGS, EN } from "@/i18n/catalog";
import { runtimeLanguage } from "@/i18n/runtime";
import { translate } from "@/i18n/translate";
import type { DatedReminder } from "@/lib/reminders";

import { purchaseListener } from "./purchase-listener";
import { armReminders, readReminderTime } from "./reminder-sync";
import { Reminders } from "./reminders";

export const PRO_SETUP_REMINDER_PREFIX = "outlayr.pro-setup";

const DAY_MS = 86_400_000;

const TITLE = {
    "autolog.1": "reminder.setup.autolog.day1.title",
    "autolog.3": "reminder.setup.autolog.day3.title",
    "autolog.7": "reminder.setup.autolog.day7.title",
    "sync.3": "settings.sync.freeSheet.turnOn",
    "sync.7": "reminder.setup.sync.day7.title",
} as const;

const BODY = {
    "autolog.1": "reminder.setup.autolog.day1.body",
    "autolog.3": "reminder.setup.autolog.day3.body",
    "autolog.7": "reminder.setup.autolog.day7.body",
    "sync.3": "reminder.setup.sync.day3.body",
    "sync.7": "reminder.setup.sync.day7.body",
} as const;

export interface AutologSignals {
    readonly android: boolean;
    readonly lastEntry: LastWalletEntry | null;
    readonly lastRunAt: number | null;
    readonly listener: boolean;
    readonly notificationTexts: readonly NotificationText[];
}

export function autologOnFrom({ android, lastEntry, lastRunAt, listener, notificationTexts }: AutologSignals): boolean {
    if (android) {
        return listener;
    }
    return lastRunAt !== null || (lastEntry !== null && lastEntry.push !== true) || notificationTexts.length > 0;
}

/** iOS reads the wallet mirrors; Android asks its notification listener. Neither needs the server. */
export const autologOn = Effect.fn("ProSetupReminderSync.autologOn")(function* autologOn(db: Database) {
    if (Platform.OS === "android") {
        return autologOnFrom({
            android: true,
            lastEntry: null,
            lastRunAt: null,
            listener: purchaseListener !== null && purchaseListener.isEnabled() && purchaseListener.apps().length > 0,
            notificationTexts: [],
        });
    }
    const [lastRunAt, lastEntry, texts] = yield* Effect.all(
        [Meta.get(db, "walletLastRunAt"), Meta.get(db, "lastWalletEntry"), Meta.get(db, "notificationTexts")],
        { concurrency: "unbounded" }
    );
    return autologOnFrom({
        android: false,
        lastEntry,
        lastRunAt,
        listener: false,
        notificationTexts: texts,
    });
});

const openStepOf = Effect.fn("ProSetupReminderSync.openStep")(function* openStepOf(db: Database) {
    if (!(yield* autologOn(db))) {
        return "autolog";
    }
    const [enabled, signedOut] = yield* Effect.all([Meta.get(db, "syncEnabled"), Meta.get(db, "syncSignedOut")], {
        concurrency: "unbounded",
    });
    return enabled && !signedOut ? null : "sync";
});

const noticeOf = (
    step: "autolog" | "sync",
    { day, fireAt }: { day: 3 | 7; fireAt: Date },
    say: (key: string) => string
): DatedReminder => {
    const key = `${step}.${day}` as const;
    return {
        body: say(BODY[key]),
        data: { open: "pro_setup", step },
        fireAt,
        id: `${PRO_SETUP_REMINDER_PREFIX}.${day}`,
        title: say(TITLE[key]),
    };
};

const reconcileProSetupReminders = Effect.fn("ProSetupReminderSync.reconcile")(function* reconcileProSetupReminders(
    db: Database
) {
    const reminders = yield* Reminders;
    const permission = yield* reminders.permission();
    // Unknown is a failed read, not a no: leave queued reminders alone until the next pass sees the answer.
    if (permission === "unknown") {
        return;
    }
    const [startedAt, time, arm] = yield* Effect.all(
        [Meta.get(db, "proSetupStartedAt"), readReminderTime(db), Meta.get(db, "onboardingArm")],
        { concurrency: "unbounded" }
    );
    const now = yield* DateTime.nowAsDate;
    const open = permission === "granted" && startedAt > 0 ? yield* openStepOf(db) : null;
    const language = runtimeLanguage();
    const say = (key: string) => translate(key, { catalog: CATALOGS[language], fallback: EN });
    const planned = proSetupReminders({ now: now.getTime(), open, startedAt, time });
    const notices: DatedReminder[] = open === null ? [] : planned.map((reminder) => noticeOf(open, reminder, say));
    if (open === "autolog" && arm === "short" && startedAt > 0) {
        const fireAt = DateTime.toDate(DateTime.makeUnsafe(startedAt + DAY_MS));
        if (fireAt.getTime() > now.getTime()) {
            notices.push({
                body: say(BODY["autolog.1"]),
                data: { open: "pro_setup", step: "autolog" },
                fireAt,
                id: `${PRO_SETUP_REMINDER_PREFIX}.1`,
                title: say(TITLE["autolog.1"]),
            });
        }
    }
    const keep = new Set(notices.map((notice) => notice.id));
    const pending = yield* reminders.pendingIds();
    yield* reminders.cancel(pending.filter((id) => id.startsWith(`${PRO_SETUP_REMINDER_PREFIX}.`) && !keep.has(id)));
    yield* armReminders(notices);
});

/** One pass at a time: overlapping passes interleave cancels and schedules, so one can cancel what the other armed. */
const inFlight = Semaphore.makeUnsafe(1);

export const syncProSetupReminders = Effect.fn("ProSetupReminderSync.sync")(function* syncProSetupReminders(
    db: Database
) {
    yield* reconcileProSetupReminders(db).pipe(inFlight.withPermits(1));
});
