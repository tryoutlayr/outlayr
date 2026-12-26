import * as Cause from "effect/Cause";
import * as Option from "effect/Option";
import {
    addNotificationResponseReceivedListener,
    clearLastNotificationResponse,
    getLastNotificationResponse,
} from "expo-notifications";
import type { NotificationResponse } from "expo-notifications";
import { useRouter } from "expo-router";
import { useRef } from "react";

import type { Database } from "@/db/client";
import { useLatest, useMirror, useOnChange, useTimers, useWhen } from "@/lib/lifecycle";
import { SILENT } from "@/state/atom-command";
import { appAtomRegistry } from "@/state/atom-registry";
import { resolveReminderTapCommand } from "@/state/surfaces-commands";
import { fireAtomCommand } from "@/state/use-atom-action";

import { decodeReminderTap } from "./notification-taps";
import type { ReminderTap } from "./notification-taps";
import { posthog } from "./posthog";

const handled = new Set<string>();
const SESSION_WAIT_MS = 2000;
let timedOut: string | undefined;

function tapKey(response: NotificationResponse) {
    return `${response.notification.request.identifier}@${response.notification.date}`;
}

// The splash can outlast this deadline, and signing in remounts the entire navigator underneath it.
export function useColdReminderDeadline(restoring: boolean) {
    const timers = useTimers();
    useWhen(restoring, () => {
        const watch = (response: NotificationResponse) => {
            timers.after(SESSION_WAIT_MS, () => {
                timedOut = tapKey(response);
            });
        };
        const subscription = addNotificationResponseReceivedListener(watch);
        const response = getLastNotificationResponse();
        if (response) {
            watch(response);
        }
        return () => {
            subscription.remove();
            timers.clear();
        };
    });
}

function trackTap(tap: ReminderTap) {
    if (!("open" in tap)) {
        return;
    }
    if (tap.open === "create" && tap.kind) {
        posthog?.capture("notification_opened", { kind: tap.kind });
    } else if (tap.open === "week_recap" || tap.open === "short") {
        posthog?.capture("notification_opened", { kind: tap.open === "short" ? "short" : "weekly_recap" });
    }
}

export function useSubscriptionReminderTaps(db: Database, ready: boolean, available: boolean | null = false): void {
    const router = useRouter();
    const state = useLatest({ ready, available });
    const timers = useTimers();
    const flush = useRef<() => void>(() => undefined);
    useOnChange([ready, available], () => {
        flush.current();
        return undefined;
    });

    useMirror([db, router], () => {
        let disposed = false;
        const waiting = new Map<string, () => void>();
        flush.current = () => {
            for (const resume of waiting.values()) {
                resume();
            }
        };
        const handle = (response: NotificationResponse | null) => {
            const parsed = decodeReminderTap(response?.notification.request.content.data);
            if (Option.isNone(parsed) || response === null) {
                return;
            }
            const key = tapKey(response);
            if (handled.has(key) || waiting.has(key)) {
                return;
            }
            const tap = parsed.value;
            const eligible = "subscription" in tap || ["short", "account", "installment", "budget"].includes(tap.open);
            let expired = timedOut === key;
            let resolving = false;
            const resume = () => {
                const { ready: admitted, available: ori } = state.current;
                if (disposed || resolving || !admitted || (eligible && ori === null && !expired)) {
                    return;
                }
                resolving = true;
                fireAtomCommand(
                    appAtomRegistry,
                    resolveReminderTapCommand,
                    { db, tap, notice: ori && !expired ? key : undefined },
                    {
                        onFailure: (cause) => {
                            waiting.delete(key);
                            console.warn("[outlayr] subscription reminder tap failed", Cause.squash(cause));
                        },
                        onSuccess: (target) => {
                            resolving = false;
                            if (disposed || !state.current.ready || handled.has(key)) {
                                return;
                            }
                            waiting.delete(key);
                            handled.add(key);
                            if (target !== null) {
                                router.navigate(target);
                                trackTap(tap);
                            }
                            const last = getLastNotificationResponse();
                            if (last && tapKey(last) === key) {
                                clearLastNotificationResponse();
                            }
                        },
                    },
                    SILENT
                );
            };
            waiting.set(key, resume);
            if (eligible && state.current.available === null) {
                timers.after(SESSION_WAIT_MS, () => {
                    if (waiting.has(key) && state.current.available === null) {
                        expired = true;
                        resume();
                    }
                });
            }
            resume();
        };

        const subscription = addNotificationResponseReceivedListener(handle);
        handle(getLastNotificationResponse());
        return () => {
            disposed = true;
            subscription.remove();
        };
    });
}
