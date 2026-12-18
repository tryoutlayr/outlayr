import { useState } from "react";
import { useIntlayer } from "react-intlayer";
import { CartesianGrid, Line, LineChart, ReferenceDot, ReferenceLine, Text, XAxis, YAxis } from "recharts";
import type { MouseHandlerDataParam, XAxisTickContentProps } from "recharts";

import { useDateFormat, useWholeMoney } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { ChartContainer } from "@/components/ui/chart";
import { useChartMotion } from "@/lib/chart-motion";
import { cn } from "@/lib/utils";

import { chartAxis } from "./detail-model";
import { monthOf, standingAt, standingOf } from "./model";
import type { GoalChart, GoalView, Standing } from "./model";
import { useGoalMoney } from "./parts";
import { SectionHead, StandingLabel } from "./shared";

const INK = "var(--color-app-ink)";
const MUTED = "var(--color-app-muted)";
const X_TICKS = 6;

function tickIndexes(length: number, max: number) {
    if (length <= 0) {
        return [];
    }
    if (length === 1) {
        return [0];
    }
    const count = Math.min(max, length);
    return [...new Set(Array.from({ length: count }, (_, index) => Math.round((index * (length - 1)) / (count - 1))))];
}

function GoalTick({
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
            fill={MUTED}
            style={{ fontFamily: "var(--font-mono)", fontSize: 11, fontVariantNumeric: "tabular-nums" }}
            textAnchor={anchor}
            verticalAnchor={verticalAnchor}
            x={x}
            y={y}
        >
            {label}
        </Text>
    );
}

function LegendMark({ color, dash }: { color: string; dash?: string }) {
    return (
        <svg aria-hidden className="flex-none" height="2" width="18">
            <line stroke={color} strokeDasharray={dash} strokeWidth="2" x1="0" x2="18" y1="1" y2="1" />
        </svg>
    );
}

/** The balance, pace and projection lines with a fixed readout that follows the cursor. */
export function BalanceChart({ chart, mode, view }: { chart: GoalChart; mode: "wide" | "compact"; view: GoalView }) {
    const copy = useIntlayer("dashboard-goals");
    const { ledger } = useDashboard();
    const format = useGoalMoney();
    const date = useDateFormat();
    const { whole } = useWholeMoney(ledger.currency);

    const { animationDuration } = useChartMotion();
    const [hover, setHover] = useState<number | null>(null);
    const compact = mode === "compact";
    const axis = chartAxis(
        Math.max(
            view.target,
            ...chart.data
                .flatMap((datum) => [datum.balance, datum.pace, datum.projected])
                .filter((value): value is number => value !== null && Number.isFinite(value))
        )
    );
    const tickDays = tickIndexes(chart.data.length, compact ? 4 : X_TICKS)
        .map((index) => chart.data[index]?.day)
        .filter((day): day is string => day !== undefined);
    const spansYears = Number(tickDays.at(-1)?.slice(0, 4)) - Number(view.startDay.slice(0, 4)) > 1;
    const tickLabel = (day: string) => {
        const month = monthOf(day);
        const short = date.monthShort(month);
        if (spansYears || day === tickDays[0] || day === tickDays.at(-1)) {
            return `${short} \u2019${day.slice(2, 4)}`;
        }
        return short;
    };
    const handleMove = (state: MouseHandlerDataParam) => {
        const raw = state.activeTooltipIndex;
        let index = raw === undefined || raw === "" ? Number.NaN : Number(raw);
        if (!Number.isInteger(index) && state.activeLabel !== undefined) {
            const label = String(state.activeLabel);
            index = chart.data.findIndex((datum) => datum.day === label);
        }
        setHover(Number.isInteger(index) && index >= 0 && index < chart.data.length ? index : null);
    };
    const { todayIndex } = chart;
    const today = chart.data[todayIndex];
    const shownIndex = hover !== null && chart.data[hover] !== undefined ? hover : todayIndex;
    const datum = chart.data[shownIndex];
    const hasPace = chart.data.some((point) => point.pace !== null);
    const hasProjection = chart.projectedDay !== null;
    const title = hasPace ? copy.chart.title : copy.chart.balance;
    let standing: Standing | null | undefined;
    if (shownIndex === todayIndex) {
        standing = standingOf(view) ?? undefined;
    } else if (datum && datum.balance !== null && datum.pace !== null) {
        standing = standingAt(ledger, view, datum.balance, datum.day) ?? undefined;
    }
    const figure = (value: number | null | undefined) =>
        value === null || value === undefined ? "–" : format(value, ledger.currency);
    const hoverDay = hover === null ? undefined : chart.data[hover]?.day;
    const legend = "text-app-caption text-muted-foreground flex items-center gap-1.5 whitespace-nowrap";
    return (
        <section className="min-w-0">
            <SectionHead title={title} />
            <div className="mt-2 flex flex-wrap items-center gap-x-[18px] gap-y-1">
                <span className={legend}>
                    <LegendMark color={INK} />
                    {copy.chart.balance}
                </span>
                {hasPace ? (
                    <span className={legend}>
                        <LegendMark color={MUTED} dash="6 4" />
                        {copy.chart.pace}
                    </span>
                ) : null}
                {hasProjection ? (
                    <span className={legend}>
                        <LegendMark color={INK} dash="2 5" />
                        {copy.chart.legendProjected}
                    </span>
                ) : null}
            </div>
            <div className={cn("mt-1 min-w-0", compact ? "h-[180px]" : "h-[240px]")}>
                <ChartContainer
                    aria-label={title.value}
                    className={cn("h-full w-full", animationDuration !== 0 && "app-goal-chart")}
                    config={{
                        balance: { color: INK, label: copy.chart.balance.value },
                        pace: { color: MUTED, label: copy.chart.pace.value },
                        projected: { color: INK, label: copy.chart.legendProjected.value },
                    }}
                >
                    <LineChart
                        data={[...chart.data]}
                        margin={{ bottom: 4, left: 0, right: 8, top: 14 }}
                        onMouseLeave={() => setHover(null)}
                        onMouseMove={handleMove}
                        onTouchMove={handleMove}
                        onTouchStart={handleMove}
                    >
                        <CartesianGrid stroke="var(--color-app-rule)" vertical={false} />
                        <XAxis
                            axisLine={false}
                            dataKey="day"
                            interval="preserveStartEnd"
                            minTickGap={12}
                            tick={GoalTick}
                            tickFormatter={(value: string | number) => tickLabel(String(value))}
                            tickLine={false}
                            ticks={tickDays}
                        />
                        <YAxis
                            axisLine={false}
                            domain={[axis.floor, axis.top]}
                            interval={0}
                            tick={{ fill: MUTED, fontFamily: "var(--font-mono)", fontSize: 11 }}
                            tickFormatter={(value: string | number) => whole(Number(value))}
                            tickLine={false}
                            ticks={axis.ticks}
                            width={56}
                        />
                        {hasPace ? (
                            <Line
                                dataKey="pace"
                                dot={false}
                                isAnimationActive={false}
                                stroke={MUTED}
                                strokeDasharray="6 4"
                                strokeWidth={1.25}
                                type="linear"
                            />
                        ) : null}
                        {hasProjection ? (
                            <Line
                                dataKey="projected"
                                dot={false}
                                isAnimationActive={false}
                                stroke={INK}
                                strokeDasharray="2 5"
                                strokeWidth={2}
                                type="linear"
                            />
                        ) : null}
                        <Line
                            dataKey="balance"
                            dot={false}
                            isAnimationActive={false}
                            stroke={INK}
                            strokeWidth={2}
                            type="monotone"
                        />
                        {today?.balance === null || today?.balance === undefined ? null : (
                            <ReferenceDot
                                fill={INK}
                                r={4}
                                stroke="var(--color-app-bg)"
                                strokeWidth={2}
                                x={today.day}
                                y={today.balance}
                            />
                        )}
                        {hoverDay === undefined ? null : (
                            <ReferenceLine stroke={MUTED} strokeDasharray="4 4" strokeWidth={1} x={hoverDay} />
                        )}
                    </LineChart>
                </ChartContainer>
            </div>
            <div className="border-y">
                <div
                    className={cn(
                        "rounded-app-sm -mx-3 grid gap-2 px-3 py-3 transition-colors",
                        compact ? "text-app-caption" : "text-app-label",
                        hover !== null && "bg-app-fill"
                    )}
                >
                    <div className="flex items-center justify-between gap-3">
                        <span className="dash-figure">{date.full(datum?.day ?? ledger.today)}</span>
                        <StandingLabel
                            className={cn("shrink-0", compact ? "text-app-caption" : "text-app-label")}
                            standing={standing}
                        />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-x-2.5 gap-y-1">
                        <span>{copy.chart.balance}</span>
                        <span className="dash-figure font-medium whitespace-nowrap">{figure(datum?.balance)}</span>
                        {hasPace ? (
                            <>
                                <span>{copy.chart.pace}</span>
                                <span className="dash-figure font-medium whitespace-nowrap">{figure(datum?.pace)}</span>
                            </>
                        ) : null}
                    </div>
                </div>
            </div>
        </section>
    );
}
