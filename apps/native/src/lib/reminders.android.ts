import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import {
    AndroidImportance,
    requestPermissionsAsync,
    SchedulableTriggerInputTypes,
    scheduleNotificationAsync,
    setNotificationChannelAsync,
} from "expo-notifications";

import type { ReminderPermission } from "@/domain/reminder";
import { translateNow } from "@/i18n/runtime";
import { duringHandoff } from "@/lib/app-handoff";
import type { Reminders as IosReminders } from "@/lib/reminders";

import {
    attemptReminders,
    cancel,
    pendingIds,
    permission,
    toPermission,
    trackPermissionRequest,
} from "./reminders-core";
import type { DatedReminder } from "./reminders-core";

export { openNotificationSettings } from "./reminders-core";
export type { DatedReminder } from "./reminders-core";

const REMINDER_CHANNEL = "reminders";

/**
 * From Android 13 the permission prompt only appears once a channel exists. Set on every use so its name follows
 * the app's language; Android keeps whatever the user changed on an existing channel.
 */
const ensureReminderChannel = Effect.fn("Reminders.ensureChannel")(function* ensureReminderChannel(
    operation: "request" | "schedule"
) {
    yield* attemptReminders(operation, () =>
        setNotificationChannelAsync(REMINDER_CHANNEL, {
            importance: AndroidImportance.DEFAULT,
            name: translateNow("settings.notifications.channel"),
        })
    );
});

const request = Effect.fn("Reminders.request")(function* request() {
    const outcome = yield* ensureReminderChannel("request").pipe(
        // The system prompt is an activity of its own.
        Effect.andThen(duringHandoff(attemptReminders("request", requestPermissionsAsync))),
        Effect.map(toPermission),
        Effect.catchTags({
            RemindersError: (error) =>
                Effect.logWarning("[outlayr] notification permission request failed", error.cause).pipe(
                    Effect.as<ReminderPermission>("unknown")
                ),
        })
    );
    yield* trackPermissionRequest(outcome);
    return outcome;
});

const schedule = Effect.fn("Reminders.schedule")(function* schedule({ id, title, body, data, fireAt }: DatedReminder) {
    yield* ensureReminderChannel("schedule");
    yield* attemptReminders("schedule", () =>
        scheduleNotificationAsync({
            content: { body, data, sound: "default", title },
            identifier: id,
            trigger: { channelId: REMINDER_CHANNEL, date: fireAt, type: SchedulableTriggerInputTypes.DATE },
        })
    );
});

export const Reminders: typeof IosReminders = Context.Reference<(typeof IosReminders)["Service"]>(
    "outlayr/lib/Reminders",
    { defaultValue: () => ({ cancel, pendingIds, permission, request, schedule }) }
);
