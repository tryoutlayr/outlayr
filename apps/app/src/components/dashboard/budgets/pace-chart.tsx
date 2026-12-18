import { useIntlayer } from "react-intlayer";
import { Line, LineChart, ReferenceDot, ReferenceLine, Text, XAxis, YAxis } from "recharts";
import type { XAxisTickContentProps } from "recharts";

import { useDateFormat, useWholeMoney } from "@/components/dashboard/home/format";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { addDays, daysBetween } from "@/lib/ledger";

const PACE_PLOT = { height: 174, width: 610 };
const CHART_LEFT = 52;
const NEAR_DAY_TICKS = 8;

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

function PaceTick({
    index,
    payload,
    textAnchor,
    tickFormatter,
    verticalAnchor,
    visibleTicksCount,
    x,
    y,
}: XAxisTickContentProps) {
    const value = String(payload.value);
    const label = tickFormatter?.(value, index) ?? value;
    let anchor = textAnchor;
    if (index === 0) {
        anchor = "start";
    } else if (index === visibleTicksCount - 1) {
        anchor = "end";
    }
    return (
        <Text
            className="text-app-caption"
            fill="var(--color-app-muted)"
            style={{ fontFamily: "var(--font-app-mono)", fontVariantNumeric: "tabular-nums" }}
            textAnchor={anchor}
            verticalAnchor={verticalAnchor}
            x={x}
            y={y}
        >
            {label}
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
}: {
    currency: string;
    daily: readonly number[];
    forecast?: number | null;
    from: string;
    height?: number;
    label: string;
    limit: number | null;
    today?: string;
    total: number;
}) {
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
        if (phase === "ahead") {
            return date.day(value);
        }
        if (index === 0) {
            return date.day(value);
        }
        if (phase === "current" && todayIndex !== null && index === todayIndex) {
            return copy.month.today.value;
        }
        if (phase === "current" || phase === "closed") {
            return date.dayNumber(value);
        }
        return date.day(value);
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
                            content={
                                <ChartTooltipContent
                                    className="min-w-36"
                                    itemCaption={(item) => {
                                        // SAFETY: Recharts puts each Line's data row object in payload.
                                        const datum = item.payload as PaceDatum | undefined;
                                        return datum ? date.full(datum.day) : undefined;
                                    }}
                                    valueFormatter={(value) => whole(Number(value))}
                                />
                            }
                            cursor={{ stroke: "var(--color-app-rule)", strokeDasharray: "3 3", strokeWidth: 1 }}
                        />
                        {limit !== null && limit > 0 ? (
                            <Line
                                activeDot={false}
                                dataKey="even"
                                dot={false}
                                isAnimationActive={false}
                                name="even"
                                stroke="var(--color-app-muted)"
                                strokeDasharray="5 5"
                                strokeWidth={1.5}
                                type="linear"
                            />
                        ) : null}
                        {phase === "ahead" ? null : (
                            <Line
                                activeDot={{
                                    fill: "var(--color-app-ink)",
                                    r: 3.5,
                                    stroke: "var(--color-app-bg)",
                                    strokeWidth: 2,
                                }}
                                dataKey="actual"
                                dot={false}
                                isAnimationActive={false}
                                name="actual"
                                stroke="var(--color-app-ink)"
                                strokeWidth={2.2}
                                type="linear"
                            />
                        )}
                        {phase === "current" && forecast !== null ? (
                            <Line
                                activeDot={false}
                                dataKey="forecast"
                                dot={false}
                                isAnimationActive={false}
                                name="forecast"
                                stroke="var(--color-app-ink)"
                                strokeDasharray="2 4"
                                strokeWidth={1.5}
                                type="linear"
                            />
                        ) : null}
                        {todayIndex !== null && todayValue !== null ? (
                            <ReferenceDot
                                fill="var(--color-app-ink)"
                                r={4}
                                stroke="var(--color-app-bg)"
                                strokeWidth={2}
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
