import { useIntlayer } from "react-intlayer";
import { Line, LineChart, ReferenceDot, ReferenceLine, Text, useXAxisTicks, XAxis, YAxis } from "recharts";
import type { XAxisTickContentProps } from "recharts";

import { useDateFormat, useWholeMoney } from "@/components/dashboard/home/format";
import { chartLine, ChartContainer, chartToday, ChartTooltip } from "@/components/ui/chart";
import { addDays, daysBetween } from "@/lib/ledger";

import { labelWidth } from "../home/pace-callouts";
import { PACE_CHART_HEIGHT } from "./pace-chart-size";

const PACE_PLOT = { height: PACE_CHART_HEIGHT, width: 610 };
const CHART_LEFT = 52;
const NEAR_DAY_TICKS = 8;
const TICK_GAP = 12;

function chartTop(value: number) {
    if (!(value > 0)) {
        return 1;
    }
    const base = 10 ** Math.floor(Math.log10(value));
    const step = value / base < 2 ? base / 10 : base / 2;
    return Math.ceil((value * 1.04) / step) * step;
}

interface PaceDatum {
    actual: number | null;
    day: string;
    even: number | null;
    forecast: number | null;
}

interface PlacedTick {
    anchor: "end" | "middle" | "start";
    left: number;
    right: number;
    x: number;
}

/** Places every label that clears the ones before it: Today first, since it names the dot, then both ends. */
function placeTicks(ticks: readonly { label: string; today: boolean; x: number }[]) {
    const placed = new Map<number, PlacedTick>();
    const first = ticks[0]?.x ?? 0;
    const last = ticks.at(-1)?.x ?? 0;
    const rank = (index: number) => {
        if (ticks[index]?.today) {
            return 0;
        }
        return index === 0 || index === ticks.length - 1 ? 1 : 2;
    };
    for (const index of [...ticks.keys()].toSorted((a, b) => rank(a) - rank(b))) {
        const tick = ticks[index];
        if (tick) {
            const width = labelWidth(tick.label);
            let spot: PlacedTick = { anchor: "middle", left: tick.x - width / 2, right: tick.x + width / 2, x: tick.x };
            if (spot.left < first) {
                spot = { anchor: "start", left: first, right: first + width, x: first };
            } else if (spot.right > last) {
                spot = { anchor: "end", left: last - width, right: last, x: last };
            }
            const { left, right } = spot;
            if (
                [...placed.values()].every((other) => left >= other.right + TICK_GAP || right <= other.left - TICK_GAP)
            ) {
                placed.set(index, spot);
            }
        }
    }
    return placed;
}

function PaceTick({ index, payload, tickFormatter, verticalAnchor, y }: XAxisTickContentProps) {
    const { month } = useIntlayer("dashboard-budgets");
    const labelOf = (value: string, at: number) => tickFormatter?.(value, at) ?? value;
    const ticks = (useXAxisTicks() ?? []).map(({ coordinate, value }, at) => {
        const label = labelOf(String(value), at);
        return { label, today: label === month.today.value, x: coordinate };
    });
    const spot = placeTicks(ticks).get(index);
    if (!spot) {
        return null;
    }
    return (
        <Text
            className="text-app-caption"
            fill="var(--color-app-muted)"
            style={{ fontFamily: "var(--font-app-mono)", fontVariantNumeric: "tabular-nums" }}
            textAnchor={spot.anchor}
            verticalAnchor={verticalAnchor}
            x={spot.x}
            y={y}
        >
            {labelOf(String(payload.value), index)}
        </Text>
    );
}

function paceTickIndexes(phase: "ahead" | "closed" | "current", total: number, todayIndex: number | null) {
    if (total <= 1) {
        return [0];
    }
    const last = total - 1;
    if (phase === "current" && todayIndex !== null) {
        return [...new Set([0, Math.floor(total / 4), todayIndex, last])].filter(
            (index) => index >= 0 && index <= last
        );
    }
    if (phase === "closed") {
        return [...new Set([0, Math.round(last / 3), Math.round((2 * last) / 3), last])];
    }
    const ticks = [0];
    for (let index = NEAR_DAY_TICKS - 1; index < last; index += NEAR_DAY_TICKS) {
        ticks.push(index);
    }
    ticks.push(last);
    return [...new Set(ticks)];
}

/** Cumulative spending through the window, an even-pace guide, the projection and today's dot. */
export interface PaceChartProps {
    currency: string;
    daily: readonly number[];
    forecast?: number | null;
    from: string;
    height?: number;
    label: string;
    limit: number | null;
    today?: string;
    total: number;
}

// Its own chunk: Recharts must stay out of the Home route closure (bundle-budget.ts).
export function PaceChart({
    currency,
    daily,
    forecast = null,
    from,
    height = PACE_PLOT.height,
    label,
    limit,
    today,
    total,
}: PaceChartProps) {
    const copy = useIntlayer("dashboard-budgets");
    const date = useDateFormat();
    const { whole } = useWholeMoney(currency);
    const lastDay = addDays(from, Math.max(0, total - 1));
    const resolvedToday =
        today ?? (daily.length > 0 && daily.length < total ? addDays(from, daily.length - 1) : undefined);
    let phase: "ahead" | "closed" | "current" = "closed";
    if (resolvedToday !== undefined) {
        if (resolvedToday < from) {
            phase = "ahead";
        } else if (resolvedToday > lastDay) {
            phase = "closed";
        } else {
            phase = "current";
        }
    }
    const todayIndex =
        phase === "current" && resolvedToday !== undefined
            ? Math.max(0, Math.min(total - 1, daysBetween(from, resolvedToday)))
            : null;
    const todayValue = todayIndex === null ? null : (daily[todayIndex] ?? daily.at(-1) ?? null);
    const maxValue = Math.max(limit ?? 0, ...daily, forecast ?? 0);
    const top = chartTop(maxValue);
    const ticks = [0, top / 2, top];
    const data: PaceDatum[] = Array.from({ length: total }, (_, index) => {
        const day = addDays(from, index);
        const actual = index < daily.length ? (daily[index] ?? null) : null;
        let projected: number | null = null;
        if (
            phase === "current" &&
            todayIndex !== null &&
            forecast !== null &&
            todayValue !== null &&
            index >= todayIndex
        ) {
            const span = Math.max(1, total - 1 - todayIndex);
            projected = todayValue + ((forecast - todayValue) * (index - todayIndex)) / span;
        }
        let even: number | null = null;
        if (limit !== null && limit > 0) {
            if (total > 1) {
                even = (limit * index) / (total - 1);
            } else if (index === 0) {
                even = limit;
            }
        }
        return { actual, day, even, forecast: projected };
    });
    const xTicks = paceTickIndexes(phase, total, todayIndex);
    const formatTick = (value: string, index: number) => {
        if (value === resolvedToday) {
            return copy.month.today.value;
        }
        if (phase === "ahead" || index === 0) {
            return date.day(value);
        }
        return date.dayNumber(value);
    };
    const config = {
        actual: { color: "var(--color-app-ink)", label: copy.kpi.spent.value },
        even: { color: "var(--color-app-muted)", label: copy.pace.even.value },
        forecast: { color: "var(--color-app-ink)", label: copy.side.forecast.value },
    };
    return (
        <figure aria-label={label} className="m-0 w-full min-w-0">
            <div className="app-chart-in w-full" style={{ height }}>
                <ChartContainer
                    className="h-full w-full"
                    config={config}
                    initialDimension={{ height, width: PACE_PLOT.width }}
                >
                    <LineChart data={data} margin={{ bottom: 4, left: 0, right: 8, top: 8 }}>
                        <XAxis
                            axisLine={false}
                            dataKey="day"
                            interval={0}
                            tick={PaceTick}
                            tickFormatter={formatTick}
                            tickLine={false}
                            ticks={xTicks.map((index) => addDays(from, index))}
                        />
                        <YAxis
                            axisLine={false}
                            tick={{
                                fill: "var(--color-app-muted)",
                                fontFamily: "var(--font-app-mono)",
                                fontSize: 11,
                            }}
                            tickFormatter={(value) => whole(Number(value))}
                            tickLine={false}
                            ticks={ticks}
                            width={CHART_LEFT}
                        />
                        {ticks.map((level) => (
                            <ReferenceLine
                                key={level}
                                stroke="var(--color-app-rule)"
                                strokeDasharray="3 4"
                                strokeWidth={1}
                                y={level}
                            />
                        ))}
                        <ChartTooltip
                            className="min-w-36"
                            color="var(--color-app-ink)"
                            hideLabel
                            itemCaption={(item) => {
                                // SAFETY: Recharts puts each Line's data row object in payload.
                                const datum = item.payload as PaceDatum | undefined;
                                return datum ? date.full(datum.day) : undefined;
                            }}
                            valueFormatter={(value) => whole(Number(value))}
                        />
                        {limit !== null && limit > 0 ? (
                            <Line
                                {...chartLine(2)}
                                dataKey="even"
                                dot={false}
                                name="even"
                                stroke="var(--color-app-muted)"
                                strokeDasharray="5 5"
                                strokeWidth={1.5}
                                type="linear"
                            />
                        ) : null}
                        {phase === "ahead" ? null : (
                            <Line
                                {...chartLine()}
                                dataKey="actual"
                                dot={false}
                                name="actual"
                                stroke="var(--color-app-ink)"
                                strokeWidth={2.2}
                                type="linear"
                            />
                        )}
                        {phase === "current" && forecast !== null ? (
                            <Line
                                {...chartLine(1)}
                                dataKey="forecast"
                                dot={false}
                                name="forecast"
                                stroke="var(--color-app-ink)"
                                strokeDasharray="2 4"
                                strokeWidth={1.5}
                                type="linear"
                            />
                        ) : null}
                        {todayIndex !== null && todayValue !== null ? (
                            <ReferenceDot
                                {...chartToday("var(--color-app-ink)")}
                                x={addDays(from, todayIndex)}
                                y={todayValue}
                            />
                        ) : null}
                    </LineChart>
                </ChartContainer>
            </div>
            <table className="sr-only">
                <caption>{label}</caption>
                <thead>
                    <tr>
                        <th scope="col">{copy.columns.date.value}</th>
                        <th scope="col">{copy.kpi.spent.value}</th>
                        <th scope="col">{copy.pace.even.value}</th>
                        <th scope="col">{copy.side.forecast.value}</th>
                    </tr>
                </thead>
                <tbody>
                    {data.map((datum) => (
                        <tr key={datum.day}>
                            <th scope="row">{date.full(datum.day)}</th>
                            <td>{datum.actual === null ? "" : whole(datum.actual)}</td>
                            <td>{datum.even === null ? "" : whole(datum.even)}</td>
                            <td>{datum.forecast === null ? "" : whole(datum.forecast)}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </figure>
    );
}
