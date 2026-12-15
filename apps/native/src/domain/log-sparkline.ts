import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import type { LogMeasure } from "./log-measure";

export interface SparklinePoint {
    amount: number;
    date: Date;
}

export interface SparklineRow {
    amount: number;
    date: Date;
    income: boolean;
}

/** A day's last instant, which is where Swift plants each daily sample. */
function endOfDay(day: Date, zone: LedgerZone): Date {
    const { startOfDay, nextDayStart } = zonedCalendar(zone);
    if (zone.timeZone !== null) {
        return new Date(nextDayStart(day.getTime()).getTime() - 1000);
    }
    return new Date(startOfDay(day).getTime() + 86_399_000);
}

function sampleEdges(
    period: "day" | "week" | "month" | "year" | "all",
    now: Date,
    zone: LedgerZone
): { edges: Date[]; unit: "day" | "month" } | null {
    const { addDays, addMonths, firstOfMonth, startOfDay } = zonedCalendar(zone);
    const today = startOfDay(now);

    if (period === "all") {
        return null;
    }

    if (period === "year") {
        const next = addMonths(firstOfMonth(now), 1);
        const edges: Date[] = [];
        let edge = addMonths(next, -12);
        while (edge.getTime() < next.getTime()) {
            // Swift labels each monthly sample with the day before its boundary.
            edges.push(endOfDay(addDays(edge, -1), zone));
            edge = addMonths(edge, 1);
        }
        edges.push(endOfDay(today, zone));
        return { edges, unit: "month" };
    }

    const start = period === "month" ? addMonths(today, -1) : addDays(today, -7);
    const edges: Date[] = [];
    let edge = endOfDay(start, zone);
    while (edge.getTime() < today.getTime()) {
        edges.push(edge);
        edge = addDays(edge, 1);
    }
    edges.push(endOfDay(today, zone));
    return { edges, unit: "day" };
}

export function sparklineSeries(
    rows: readonly SparklineRow[],
    measure: LogMeasure,
    period: "day" | "week" | "month" | "year" | "all",
    now: Date,
    zone = DEVICE_ZONE
): SparklinePoint[] {
    const sampled = sampleEdges(period, now, zone);
    if (!sampled) {
        return [];
    }

    const sorted = [...rows].sort((a, b) => a.date.getTime() - b.date.getTime());
    const windowStart = sampled.edges[0]?.getTime() ?? 0;

    if (measure === "net") {
        let running = 0;
        let index = 0;
        return sampled.edges.map((edge) => {
            for (;;) {
                const row = sorted[index];
                if (row === undefined || row.date.getTime() >= edge.getTime()) {
                    break;
                }
                running += row.income ? row.amount : -row.amount;
                index += 1;
            }
            return { amount: running, date: edge };
        });
    }

    const wantIncome = measure === "in";
    let index = 0;
    return sampled.edges.map((edge) => {
        let bucket = 0;
        for (;;) {
            const row = sorted[index];
            if (row === undefined || row.date.getTime() >= edge.getTime()) {
                break;
            }
            if (row.income === wantIncome && row.date.getTime() > windowStart) {
                bucket += row.amount;
            }
            index += 1;
        }
        return { amount: bucket, date: edge };
    });
}
