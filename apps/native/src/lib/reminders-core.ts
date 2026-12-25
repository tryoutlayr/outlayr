import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import {
    cancelScheduledNotificationAsync,
    getAllScheduledNotificationsAsync,
    getPermissionsAsync,
} from "expo-notifications";
import type { NotificationPermissionsStatus } from "expo-notifications";
import { Linking } from "react-native";

import type { ReminderPermission } from "@/domain/reminder";
import { expectHandoff } from "@/lib/app-handoff";
import { trackUsage } from "@/lib/usage-events";

const RemindersOperation = Schema.Literals(["cancel", "pending", "permission", "request", "schedule"]);

export class RemindersError extends Schema.TaggedError<RemindersError>()("RemindersError", {
    cause: Schema.Defect(),
    operation: RemindersOperation,
}) {
    override get message(): string {
        return `Reminders ${this.operation} failed`;
    }
}

export const attemptReminders = <A>(operation: typeof RemindersOperation.Type, run: () => Promise<A>) =>
    Effect.tryPromise({ catch: (cause) => new RemindersError({ cause, operation }), try: run });

export function toPermission(result: NotificationPermissionsStatus): ReminderPermission {
    if (result.granted) {
        return "granted";
    }
    return result.canAskAgain ? "undetermined" : "denied";
}

/** "unknown" means the ask threw, so no outcome was reached to report. */
export const trackPermissionRequest = (permission: ReminderPermission): Effect.Effect<void> =>
    permission === "unknown"
        ? Effect.void
        : Effect.sync(() => trackUsage("notification_permission", { granted: permission === "granted" }));

export interface DatedReminder {
    body: string;
    data: Record<string, string>;
    fireAt: Date;
    id: string;
    title: string;
}

export const permission = Effect.fn("Reminders.permission")(function* permission() {
    return yield* attemptReminders("permission", getPermissionsAsync).pipe(
        Effect.map(toPermission),
        Effect.catchTags({
            RemindersError: (error) =>
                Effect.logWarning("[outlayr] notification permission read failed", error.cause).pipe(
                    Effect.as<ReminderPermission>("unknown")
                ),
        })
    );
});

export const pendingIds = Effect.fn("Reminders.pendingIds")(function* pendingIds() {
    return yield* attemptReminders("pending", getAllScheduledNotificationsAsync).pipe(
        Effect.map((requests) => requests.map((pending) => pending.identifier)),
        Effect.catchTags({ RemindersError: () => Effect.succeed<string[]>([]) })
    );
});

// cancelScheduledNotificationAsync mutates one shared iOS notification queue, so overlapping cancels race each other.
export const cancel = Effect.fn("Reminders.cancel")(function* cancel(ids: readonly string[]) {
    for (const id of ids) {
        yield* attemptReminders("cancel", () => cancelScheduledNotificationAsync(id));
    }
});

export function openNotificationSettings(): void {
    expectHandoff();
    Effect.runFork(
        Effect.tryPromise(() => Linking.openSettings()).pipe(
            Effect.catchTags({
                UnknownError: (error) =>
                    Effect.logWarning("[outlayr] opening notification settings failed", error.cause),
            })
        )
    );
}
