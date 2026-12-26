import { useAtomValue } from "@effect/atom-react/Hooks";
import * as Cause from "effect/Cause";
import * as Atom from "effect/reactivity/Atom";
import { useRef, useState } from "react";

import type { Database } from "@/db/client";
import { shortfall } from "@/domain/ori-today";
import type { Shortage } from "@/domain/short-reminder";
import { useLanguage } from "@/i18n/context";
import { useAppActive } from "@/lib/app-state";
import { useLayoutMirror, useMirror, useTimers } from "@/lib/lifecycle";
import { shortAlertsOn, syncShortReminder } from "@/lib/short-reminder-sync";
import { createCommand, SILENT } from "@/state/atom-command";
import { appAtomRegistry } from "@/state/atom-registry";
import { useAtomAction } from "@/state/use-atom-action";

import { subscribeToSettingChanges, subscribeToTableChanges } from "./database-changes";
import { useRunwayLedger } from "./runway";

const TABLES = [
    "transactions",
    "transfers",
    "accounts",
    "savingsGoals",
    "installmentPlans",
    "installments",
    "installmentAllocations",
    "outsidePayments",
    "outsideMoves",
    "categories",
];
const SETTING_KEYS = [
    "installmentReminders",
    "hideAmounts",
    "currency",
    "notificationOption",
    "notificationHour",
    "notificationMinute",
    "runwayAccounts",
    "runwayGoals",
    "oriTodayDismissed",
    "homeTimeZone",
    "timeZone",
] as const;

const transitioning = Atom.make(false).pipe(Atom.withLabel("short-reminder:transition"));

export const reminderTransitions = {
    transitionStart: () => appAtomRegistry.set(transitioning, true),
    transitionEnd: () => appAtomRegistry.set(transitioning, false),
    gestureCancel: () => appAtomRegistry.set(transitioning, false),
};

const sync = createCommand({
    execute: ({ db, shortage }: { db: Database; shortage: Shortage | null }) => syncShortReminder(db, shortage),
    label: "short-reminder:sync",
});

function Reader({ db, publish }: { db: Database; publish: (shortage: Shortage | null) => void }) {
    const [now] = useState(() => new Date());
    const published = useRef(false);
    const { runway, zone } = useRunwayLedger(db, now.getTime());
    const short = shortfall({ runway, now, zone, charges: [] });
    // All ledger reads are synchronous. Drop the subscriptions before waiting on the OS queue.
    useLayoutMirror([], () => {
        if (!published.current) {
            published.current = true;
            publish(
                short && { row: short.row, exact: short.exact, payday: short.payday, currency: runway.currency, zone }
            );
        }
        return undefined;
    });
    return null;
}

export function ShortReminderMount({ db }: { db: Database }) {
    const active = useAppActive();
    const moving = useAtomValue(transitioning);
    const { language } = useLanguage();
    const timers = useTimers();
    const [revision, request] = useState(1);
    const [started, start] = useState(0);
    const [phase, setPhase] = useState<"idle" | "reading" | "scheduling">("idle");
    const reconcile = useAtomAction(
        sync,
        {
            onFailure: (cause) => console.warn("[outlayr] short reminder failed", Cause.squash(cause)),
            onSettled: () => setPhase("idle"),
        },
        SILENT
    );

    useMirror([db, active, language], () => {
        if (!active) {
            return undefined;
        }
        const changed = () => request((value) => value + 1);
        changed();
        const releases = TABLES.map((table) => subscribeToTableChanges(table, changed));
        releases.push(subscribeToSettingChanges(db, changed, SETTING_KEYS));
        return () => {
            for (const release of releases) {
                release();
            }
        };
    });
    const publish = (shortage: Shortage | null) => {
        setPhase("scheduling");
        reconcile({ db, shortage });
    };
    useMirror([active, moving, revision, started, phase, db], () => {
        if (!active || moving || phase !== "idle" || revision === started) {
            return undefined;
        }
        let idle: number | undefined;
        const cancel = timers.after(3000, () => {
            idle = requestIdleCallback(() => {
                start(revision);
                try {
                    if (shortAlertsOn(db)) {
                        setPhase("reading");
                    } else {
                        publish(null);
                    }
                } catch (error) {
                    console.warn("[outlayr] payment alerts read failed", error);
                }
            });
        });
        return () => {
            cancel();
            if (idle !== undefined) {
                cancelIdleCallback(idle);
            }
        };
    });
    return active && !moving && phase === "reading" ? <Reader db={db} publish={publish} /> : null;
}
