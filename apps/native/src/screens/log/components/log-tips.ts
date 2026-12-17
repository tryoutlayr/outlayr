import { DEVICE_ZONE } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import type { LogTip } from "@/data/app-meta-registry";
import { addLocalDays, daysBetween, startOfLocalDay } from "@/domain/local-day";

export const LOG_TIPS = ["voice", "autolog", "balance_check"] as const satisfies readonly LogTip[];

/** The tips stop being offered this many local days after the first hand-saved entry. */
export const LOG_TIP_WINDOW_DAYS = 7;

export interface LogTipInput {
    readonly autologOn: boolean;
    readonly done: readonly LogTip[];
    readonly firstDictated: boolean;
    readonly nowMs: number;
    readonly startedAt: number;
    readonly zone?: LedgerZone;
}

export function logTipFor({
    autologOn,
    done,
    firstDictated,
    nowMs,
    startedAt,
    zone = DEVICE_ZONE,
}: LogTipInput): LogTip | null {
    if (startedAt <= 0) {
        return null;
    }
    const startDay = startOfLocalDay(startedAt, zone);
    const today = startOfLocalDay(nowMs, zone);
    const day = daysBetween(startDay, today);
    if (day < 0 || day >= LOG_TIPS.length) {
        return null;
    }
    if (nowMs >= addLocalDays(startDay, LOG_TIP_WINDOW_DAYS, zone)) {
        return null;
    }
    const tip = LOG_TIPS[day];
    if (tip === undefined || done.includes(tip)) {
        return null;
    }
    if (tip === "voice" && firstDictated) {
        return null;
    }
    if (tip === "autolog" && autologOn) {
        return null;
    }
    return tip;
}
