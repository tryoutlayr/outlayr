import * as Effect from "effect/Effect";
import { useSyncExternalStore } from "react";

import type { ReminderPermission } from "@/domain/reminder";
import { subscribeAppState } from "@/lib/app-state";

import { permission } from "./reminders-core";

let current: ReminderPermission | null = null;
const watchers = new Set<() => void>();

function refresh() {
    Effect.runFork(
        permission().pipe(
            Effect.tap((next) =>
                Effect.sync(() => {
                    current = next;
                    for (const notify of watchers) {
                        notify();
                    }
                })
            )
        )
    );
}

// The system's own dialog and the phone's settings both take the app out of `active`, so coming back is the change.
function subscribe(notify: () => void): () => void {
    watchers.add(notify);
    refresh();
    const stop = subscribeAppState((status) => {
        if (status === "active") {
            refresh();
        }
    });
    return () => {
        watchers.delete(notify);
        stop();
    };
}

const snapshot = () => current;

/** Null until the phone first answers. */
export function useNotificationPermission(): ReminderPermission | null {
    return useSyncExternalStore(subscribe, snapshot);
}

/** What the phone blocks is not on, whatever the setting says. Unread or unreadable, the settings stand. */
export const phoneBlocksNotifications = (asked: ReminderPermission | null): boolean =>
    asked === "denied" || asked === "undetermined";
