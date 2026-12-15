import { generateSchedule } from "@outlayr/money/installments";
import type { InstallmentInterval, InstallmentLike, MonthDay } from "@outlayr/money/installments";
import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import type { TranslateFn } from "@/i18n/context";

import { daysBetween, localDayKey } from "./local-day";

export interface PlanTerms {
    count: number;
    interval: InstallmentInterval | null;
    upfront: boolean;
}

const WEEK = 7;
const MONTHS_IN_YEAR = 12;
const LAST_DAY_ORDER = 32;

interface DueDay {
    day: number;
    last: number;
    month: number;
    dueDate: Date;
}

function anchoredDay(dates: readonly DueDay[]): MonthDay {
    return dates.every(({ day, last }) => day === last) ? "last" : Math.max(...dates.map(({ day }) => day));
}

function dayOrder(day: MonthDay): number {
    return day === "last" ? LAST_DAY_ORDER : day;
}

function isMonthly(dates: readonly DueDay[]): boolean {
    const anchor = anchoredDay(dates);
    return dates.every(
        ({ day, last, month }, index) =>
            day === (anchor === "last" ? last : Math.min(anchor, last)) &&
            (index === 0 || month - (dates[index - 1]?.month ?? month) === 1)
    );
}

function dayGap(dates: readonly DueDay[]): number | null {
    const [first, second] = dates;
    const gap = first && second ? daysBetween(first.dueDate.getTime(), second.dueDate.getTime()) : 0;
    const even = dates.every(
        (date, index) =>
            index === 0 || daysBetween((dates[index - 1] ?? date).dueDate.getTime(), date.dueDate.getTime()) === gap
    );
    return gap > 0 && even ? gap : null;
}

function semimonthlyDays(dates: readonly DueDay[], zone: LedgerZone): readonly [MonthDay, MonthDay] | null {
    const [first] = dates;
    if (!first) {
        return null;
    }
    const days = [
        anchoredDay(dates.filter((_, index) => index % 2 === 0)),
        anchoredDay(dates.filter((_, index) => index % 2 === 1)),
    ].sort((a, b) => dayOrder(a) - dayOrder(b));
    const [early, late] = days;
    if (early === undefined || late === undefined || early === late) {
        return null;
    }
    const regenerated = generateSchedule(
        {
            amount: { each: 1 },
            count: dates.length,
            currency: "USD",
            firstDue: first.dueDate,
            interval: { days: [early, late], kind: "semimonthly" },
            purchaseDay: first.dueDate,
        },
        zone
    );
    const matches = regenerated.every(
        (row, index) =>
            localDayKey(row.dueDate.getTime(), zone) ===
            localDayKey(dates[index]?.dueDate.getTime() ?? Number.NaN, zone)
    );
    return matches ? [early, late] : null;
}

function inferredInterval(dates: readonly DueDay[], zone: LedgerZone): InstallmentInterval | null {
    if (isMonthly(dates)) {
        return { every: 1, kind: "months" };
    }
    const gap = dayGap(dates);
    if (gap !== null) {
        return { every: gap, kind: "days" };
    }
    const days = semimonthlyDays(dates, zone);
    return days === null ? null : { days, kind: "semimonthly" };
}

export function planFromRows(rows: readonly InstallmentLike[], zone = DEVICE_ZONE): PlanTerms | null {
    const { at, parts } = zonedCalendar(zone);
    const dates = rows
        .filter((row) => row.sequence > 0)
        .sort((a, b) => a.sequence - b.sequence)
        .map(({ dueDate }) => {
            const { date: day, year, month } = parts(dueDate.getTime());
            const last = parts(at(year, month + 1, 0).getTime()).date;
            return { day, dueDate, last, month: year * MONTHS_IN_YEAR + month };
        });
    const upfront = rows.some((row) => row.sequence === 0);
    if (dates.length < 2) {
        return dates.length === 0 ? null : { count: 1, interval: null, upfront };
    }
    const interval = inferredInterval(dates, zone);
    return interval === null ? null : { count: dates.length, interval, upfront };
}

function cadencePhrase(t: TranslateFn, interval: InstallmentInterval, cuotas: string): string {
    switch (interval.kind) {
        case "days": {
            return interval.every === WEEK
                ? t("installments.plan.weekly", { cuotas })
                : t("installments.plan.everyDays", { count: interval.every, cuotas });
        }
        case "months": {
            return t("installments.plan.everyMonths", { count: interval.every, cuotas });
        }
        case "semimonthly": {
            const [first, second] = interval.days;
            return second === "last"
                ? t("installments.plan.semimonthlyLast", { cuotas, first })
                : t("installments.plan.semimonthly", { cuotas, first, second });
        }
        default: {
            return cuotas;
        }
    }
}

export function planPhrase(t: TranslateFn, { count, interval, upfront }: PlanTerms): string {
    const cuotas = t("installments.plan.cuotas", { count });
    const plan = count > 1 && interval !== null ? cadencePhrase(t, interval, cuotas) : cuotas;
    return upfront ? t("installments.plan.upfront", { plan }) : plan;
}

export function orderPlanPhrase(
    t: TranslateFn,
    standings: readonly { row: InstallmentLike }[],
    zone = DEVICE_ZONE
): string | null {
    const terms = planFromRows(
        standings.map(({ row }) => row),
        zone
    );
    return terms === null ? null : planPhrase(t, terms);
}
