import { addDays, startOfDay } from "@outlayr/money/calendar";
import * as Schema from "effect/Schema";

import { FREE_ACCOUNTS } from "./pro-limits";
import type { TimeOfDay } from "./reminder";

export const ProSetupStep = Schema.Literals(["sync", "accounts", "bank", "autolog", "profiles"]);
export type ProSetupStep = typeof ProSetupStep.Type;

/** The month-one checklist and its reminders both stop after this window. */
export const SETUP_WINDOW_DAYS = 30;

const DAY_MS = 86_400_000;

export const inSetupWindow = (since: Date | null, now: number) =>
    since !== null && now < since.getTime() + SETUP_WINDOW_DAYS * DAY_MS;

export interface ProSetupInput {
    readonly accounts: number;
    readonly autologOn: boolean;
    /** "hidden" unless the held plan includes banking and the offer is live. */
    readonly bank: "hidden" | boolean;
    /** Profiles owned or joined; "hidden" unless the server says profile sharing is on for this account. */
    readonly profiles: "hidden" | number;
    readonly syncOn: boolean;
}

export interface ProSetupRow {
    readonly count?: number;
    readonly done: boolean;
    readonly step: ProSetupStep;
}

export function proSetupSteps({ accounts, autologOn, bank, profiles, syncOn }: ProSetupInput): ProSetupRow[] {
    const rows: ProSetupRow[] = [
        { done: syncOn, step: "sync" },
        { count: accounts, done: accounts > FREE_ACCOUNTS, step: "accounts" },
    ];
    if (bank !== "hidden") {
        rows.push({ done: bank, step: "bank" });
    }
    rows.push({ done: autologOn, step: "autolog" });
    if (profiles !== "hidden") {
        rows.push({ count: profiles, done: profiles > 0, step: "profiles" });
    }
    return rows;
}

export interface ProSetupReminder {
    readonly day: 3 | 7;
    readonly fireAt: Date;
}

export interface ProSetupReminderInput {
    /** Only the steps the device can see without the server are worth naming. */
    readonly open: Extract<ProSetupStep, "autolog" | "sync"> | null;
    readonly now: number;
    readonly startedAt: number;
    readonly time: TimeOfDay;
}

const REMINDER_DAYS = [3, 7] as const satisfies readonly ProSetupReminder["day"][];

export function proSetupReminders({ open, now, startedAt, time }: ProSetupReminderInput): ProSetupReminder[] {
    if (open === null || startedAt === 0 || now > startedAt + 8 * DAY_MS) {
        return [];
    }
    return REMINDER_DAYS.flatMap((day) => {
        const fireAt = addDays(startOfDay(new Date(startedAt)), day);
        fireAt.setHours(time.hour, time.minute, 0, 0);
        return fireAt.getTime() > now ? [{ day, fireAt }] : [];
    });
}
