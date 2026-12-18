import { daysBetween } from "@/lib/ledger";

import { addMonths, monthOf } from "./model";
import type { MonthAdded } from "./model";

const DAYS_PER_MONTH = 30.44;
const AXIS_ROWS = 4;
const AXIS_STEPS = [1, 2, 2.5, 5, 10] as const;

export interface FinishStripModel {
    duePercent: number;
    months: string[];
    projectedPercent: number;
}

/** Markers on a track from today to the later of the due date and the projection, labelled by month. */
export function finishStripModel(
    today: string,
    dueDay: string,
    projectedDay: string,
    maxLabels = 12
): FinishStripModel {
    const end = dueDay > projectedDay ? dueDay : projectedDay;
    const span = Math.max(1, daysBetween(today, end));
    const percentOf = (day: string) => Math.min(100, Math.max(0, (daysBetween(today, day) / span) * 100));
    const first = monthOf(today);
    const last = monthOf(end);
    const count =
        (Number(last.slice(0, 4)) - Number(first.slice(0, 4))) * 12 +
        Number(last.slice(5, 7)) -
        Number(first.slice(5, 7));
    const intervals = Math.min(count, maxLabels - 1);
    const months = Array.from({ length: intervals + 1 }, (_, index) =>
        addMonths(first, Math.round((index * count) / Math.max(1, intervals)))
    );
    return {
        duePercent: percentOf(dueDay),
        months,
        projectedPercent: percentOf(projectedDay),
    };
}

export type ScenarioTiming =
    | { kind: "early"; months: number }
    | { kind: "late"; months: number }
    | { kind: "none" }
    | { kind: "onTime" };

/** Whole months early or late against the target date, matching the model's late-month rounding. */
export function scenarioTiming(targetDay: string, finishDay: string | null): ScenarioTiming {
    if (finishDay === null) {
        return { kind: "none" };
    }
    if (finishDay > targetDay) {
        return {
            kind: "late",
            months: Math.max(1, Math.round(daysBetween(targetDay, finishDay) / DAYS_PER_MONTH)),
        };
    }
    if (finishDay < targetDay) {
        return {
            kind: "early",
            months: Math.max(1, Math.round(daysBetween(finishDay, targetDay) / DAYS_PER_MONTH)),
        };
    }
    return { kind: "onTime" };
}

export interface ChartAxis {
    floor: number;
    ticks: number[];
    top: number;
}

/** Round axis ticks for the balance chart, always starting at zero. */
export function chartAxis(max: number): ChartAxis {
    if (!(max > 0)) {
        return {
            floor: 0,
            ticks: Array.from({ length: AXIS_ROWS + 1 }, (_, index) => index),
            top: AXIS_ROWS,
        };
    }
    const rough = max / AXIS_ROWS;
    const magnitude = 10 ** Math.floor(Math.log10(rough));
    const step = (AXIS_STEPS.find((factor) => factor * magnitude >= rough) ?? 10) * magnitude;
    const rows = Math.max(1, Math.ceil(max / step));
    return {
        floor: 0,
        ticks: Array.from({ length: rows + 1 }, (_, index) => index * step),
        top: rows * step,
    };
}

export interface NetAdditions {
    current: { month: string; total: number } | null;
    full: { count: number; from: string; to: string; total: number } | null;
}

/** Full months in one total, plus the open month's net additions. */
export function netAdditions(months: readonly MonthAdded[]): NetAdditions {
    const full = months.filter((month) => !month.current && !month.opening);
    const current = months.find((month) => month.current) ?? null;
    const [first] = full;
    const last = full.at(-1);
    return {
        current: current === null ? null : { month: current.month, total: current.net },
        full:
            first === undefined || last === undefined
                ? null
                : {
                      count: full.length,
                      from: first.month,
                      to: last.month,
                      total: full.reduce((sum, month) => sum + month.net, 0),
                  },
    };
}
