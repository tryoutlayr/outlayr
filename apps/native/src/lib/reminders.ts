import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { requestPermissionsAsync, SchedulableTriggerInputTypes, scheduleNotificationAsync } from "expo-notifications";

import type { ReminderPermission } from "@/domain/reminder";

import {
    attemptReminders,
    cancel,
    pendingIds,
    permission,
    toPermission,
    trackPermissionRequest,
} from "./reminders-core";
import type { DatedReminder, RemindersError } from "./reminders-core";

export { openNotificationSettings } from "./reminders-core";
export type { DatedReminder } from "./reminders-core";

const request = Effect.fn("Reminders.request")(function* request() {
    const outcome = yield* attemptReminders("request", () =>
        requestPermissionsAsync({
            ios: { allowAlert: true, allowBadge: true, allowSound: true },
        })
    ).pipe(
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

/** One-shot DATE trigger, not a repeat: a chain's next charge is recomputed, so each sweep re-arms it by identifier. */
const schedule = Effect.fn("Reminders.schedule")(function* schedule({ id, title, body, data, fireAt }: DatedReminder) {
    yield* attemptReminders("schedule", () =>
        scheduleNotificationAsync({
            content: { body, data, sound: "default", title },
            identifier: id,
            trigger: { date: fireAt, type: SchedulableTriggerInputTypes.DATE },
        })
    );
});

export const Reminders = Context.Reference<{
    readonly cancel: (ids: readonly string[]) => Effect.Effect<void, RemindersError>;
    readonly pendingIds: () => Effect.Effect<string[]>;
    readonly permission: () => Effect.Effect<ReminderPermission>;
    readonly request: () => Effect.Effect<ReminderPermission>;
    readonly schedule: (reminder: DatedReminder) => Effect.Effect<void, RemindersError>;
}>("outlayr/lib/Reminders", {
    defaultValue: () => ({ cancel, pendingIds, permission, request, schedule }),
});
