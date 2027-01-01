import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import { getAppIconName, setAlternateAppIcon, supportsAlternateIcons } from "expo-alternate-app-icons";
import { useFocusEffect } from "expo-router";
import { useSyncExternalStore } from "react";

import { appIconTransition } from "@/domain/app-icons";
import type { AppIconEvent, AppIconState } from "@/domain/app-icons";
import { translateNow } from "@/i18n/runtime";
import { notifyFailure } from "@/lib/notify";
import { createCommand, SILENT } from "@/state/atom-command";
import { useAtomAction } from "@/state/use-atom-action";

const setAppIconCommand = createCommand({
    execute: (name: string | null) => Effect.tryPromise(() => setAlternateAppIcon(name)).pipe(Effect.as(name)),
    label: "app-icon:set",
});

export const alternateIconsSupported: boolean = supportsAlternateIcons;

/** iOS is the only record of which icon is on, so a setting can never disagree with the home screen. */
function readAppIconName(): string | null {
    try {
        return getAppIconName();
    } catch {
        return null;
    }
}

export interface AppIconControl {
    /** Null is the primary icon. */
    active: string | null;
    choose: (name: string | null) => void;
}

/** One for the app: Appearance and the App icon page can both be open, and iOS takes one request at a time. */
let state: AppIconState | null = null;
const listeners = new Set<() => void>();

function currentState(): AppIconState {
    state ??= { active: readAppIconName(), pending: null };
    return state;
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

function commit(next: AppIconState): void {
    state = next;
    for (const listener of listeners) {
        listener();
    }
}

function apply(event: AppIconEvent): boolean {
    const before = currentState();
    const next = appIconTransition(before, event);
    if (next === before) {
        return false;
    }
    commit(next);
    return true;
}

/** Re-reads the icon, which can change outside this app's own requests. */
function refresh(): void {
    // Mid-flight it would undo the optimistic tap for a frame.
    if (currentState().pending === null) {
        const active = readAppIconName();
        if (active !== currentState().active) {
            commit({ active, pending: null });
        }
    }
}

export function useAppIcon(): AppIconControl {
    const { active } = useSyncExternalStore(subscribe, currentState);

    useFocusEffect(refresh);

    const setIcon = useAtomAction(
        setAppIconCommand,
        {
            onFailure: (cause) => {
                const asked = currentState().pending;
                const reported = readAppIconName();
                apply({ kind: "rejected", reported });
                // iOS can report a failure after the change, as when a link opens over its own alert.
                if (asked?.name === reported) {
                    return;
                }
                console.error("App icon change failed", Cause.squash(cause));
                notifyFailure({
                    body: translateNow("settings.appIcon.failedBody"),
                    title: translateNow("settings.appIcon.failedTitle"),
                });
            },
            onSuccess: (name) => {
                apply({ kind: "resolved", name });
            },
        },
        SILENT
    );

    const choose = (name: string | null) => {
        if (apply({ kind: "tap", name })) {
            setIcon(name);
        }
    };

    return { active, choose };
}
