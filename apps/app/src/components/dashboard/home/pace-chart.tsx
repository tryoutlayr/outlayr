import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useId } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";
import {
    Line,
    LineChart,
    ReferenceDot,
    ReferenceLine,
    Text,
    XAxis,
    YAxis,
    useChartWidth,
    usePlotArea,
    useXAxisScale,
    useYAxisScale,
} from "recharts";
import type { TooltipPayloadEntry, XAxisTickContentProps } from "recharts";

import { useAccountFlows } from "@/components/dashboard/accounts/flows";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import type { ChartConfig } from "@/components/ui/chart";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { periodOf } from "@/lib/dashboard-series-period";
import { useDisplayFormat } from "@/lib/ledger-settings";

import { EveryDayTrigger } from "./every-day-trigger";
import { useCategoryName, useDateFormat, usePaceNames } from "./format";
import { paceCallouts, spendingPace } from "./pace";
import type { PaceCallout, PacePoint } from "./pace";

const MARGIN = { bottom: 28, left: 2, right: 104, top: 30 };
const MAX_TICKS = 5;
const HEADROOM = 1.18;
const END_LABEL_GAP = 8;
const END_LABEL_INSET = 2;
const END_LABEL_ASCENT = 12;
const END_LABEL_LINE = 14;
const END_LABEL_HEIGHT = END_LABEL_ASCENT + END_LABEL_LINE + 3;
const END_LABEL_ABOVE = END_LABEL_HEIGHT + 1;
const END_LABEL_STACK_GAP = 8;
const CALLOUT_STEM = 20;
const MONO_CHAR_WIDTH = 7.5;
const MIN_LABEL_CHARS = 4;
const MAX_LABEL_CHARS = 14;
const MAX_CALLOUT_CHARS = 14;
const CALLOUT_EDGE = 0.12;

interface AnnotationCallout {
    amount: string;
    day: string;
    label: string;
    point: PacePoint;
}

interface EndAnnotation {
    amount: string;
    name: string;
    value: number;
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
            style={{ fontFamily: "var(--font-mono)", fontVariantNumeric: "tabular-nums" }}
            textAnchor={anchor}
            verticalAnchor={verticalAnchor}
            x={x}
            y={y}
        >
            {label}
        </Text>
    );
}

function tickIndexes(length: number) {
    if (length <= 0) {
        return [];
    }
    if (length === 1) {
        return [0];
    }
    const count = Math.min(MAX_TICKS, length);
    return [...new Set(Array.from({ length: count }, (_, index) => Math.round((index * (length - 1)) / (count - 1))))];
}

function calloutPoint(points: readonly PacePoint[], callout: PaceCallout) {
    const exact = points.find((point) => point.day === callout.day);
    if (exact) {
        return exact;
    }
    return points.find((point) => point.day >= callout.day) ?? points.at(-1);
}

function truncate(text: string, max: number) {
    if (text.length <= max) {
        return text;
    }
    return `${text.slice(0, Math.max(1, max - 1)).trimEnd()}…`;
}

function pointOf(item: TooltipPayloadEntry): PacePoint | undefined {
    // SAFETY: Recharts puts each Line's data row object in payload.
    return item.payload as PacePoint | undefined;
}

function CalloutAnnotation({
    anchor,
    callout,
    x,
    y,
}: {
    anchor: "start" | "middle" | "end";
    callout: AnnotationCallout;
    x: number;
    y: number;
}) {
    const label = truncate(callout.label, MAX_CALLOUT_CHARS);
    return (
        <g data-callout={callout.day}>
            <line stroke="var(--color-app-strong)" strokeWidth={1} x1={x} x2={x} y1={y - CALLOUT_STEM} y2={y} />
            <text
                className="text-app-caption font-medium"
                fill="var(--color-app-ink)"
                textAnchor={anchor}
                x={x}
                y={y - CALLOUT_STEM - 4}
            >
                {label ? <tspan>{label}</tspan> : null}
                <tspan className="dash-figure font-normal" dx={label ? 4 : 0}>
                    {callout.amount}
                </tspan>
            </text>
        </g>
    );
}

function EndLabel({
    amount,
    name,
    tone,
    top,
    x,
}: {
    amount: string;
    name: string;
    tone: "current" | "previous";
    top: number;
    x: number;
}) {
    const nameY = top + END_LABEL_ASCENT;
    const amountY = nameY + END_LABEL_LINE;
    const fill = tone === "current" ? "var(--color-app-trace)" : "var(--color-app-muted)";
    return (
        <g>
            <text className="dash-figure text-app-caption" fill={fill} textAnchor="start" x={x} y={nameY}>
                {name}
            </text>
            <text className="dash-figure text-app-caption" fill={fill} textAnchor="start" x={x} y={amountY}>
                {amount}
            </text>
        </g>
    );
}

function PaceAnnotations({
    callouts,
    current,
    lastDay,
    previous,
}: {
    callouts: readonly AnnotationCallout[];
    current: EndAnnotation | null;
    lastDay: string;
    previous: EndAnnotation | null;
}) {
    const width = useChartWidth();
    const plotArea = usePlotArea();
    const xScale = useXAxisScale();
    const yScale = useYAxisScale();
    if (!width || !plotArea || !xScale || !yScale) {
        return null;
    }

    const xOf = (day: string) => xScale(day, { position: "middle" });
    const yOf = (value: number) => yScale(value);
    const endX = xOf(lastDay);
    const available = endX === undefined ? 0 : width - endX - END_LABEL_GAP - END_LABEL_INSET;
    const labelChars = Math.max(MIN_LABEL_CHARS, Math.min(MAX_LABEL_CHARS, Math.floor(available / MONO_CHAR_WIDTH)));
    const previousY = previous ? yOf(previous.value) : undefined;
    const currentY = current ? yOf(current.value) : undefined;
    const currentHigher = previous !== null && current !== null && current.value > previous.value;
    const aboveY = currentHigher ? currentY : previousY;
    const belowY = currentHigher ? previousY : currentY;
    const plotTop = plotArea.y;
    const plotBottom = plotArea.y + plotArea.height;
    const clampTop = (top: number) => Math.min(Math.max(top, plotTop), plotBottom - END_LABEL_HEIGHT);
    let aboveTop = aboveY === undefined ? undefined : aboveY - END_LABEL_ABOVE;
    let belowTop = belowY;
    if (aboveTop !== undefined && belowTop !== undefined) {
        const gap = belowTop - (aboveTop + END_LABEL_HEIGHT);
        if (gap < END_LABEL_STACK_GAP) {
            const push = (END_LABEL_STACK_GAP - gap) / 2;
            aboveTop -= push;
            belowTop += push;
        }
        aboveTop = clampTop(aboveTop);
        belowTop = clampTop(belowTop);
        const needed = aboveTop + END_LABEL_HEIGHT + END_LABEL_STACK_GAP;
        if (belowTop < needed) {
            belowTop = Math.min(plotBottom - END_LABEL_HEIGHT, needed);
            if (belowTop < needed) {
                aboveTop = Math.max(plotTop, belowTop - END_LABEL_HEIGHT - END_LABEL_STACK_GAP);
            }
        }
    } else if (aboveTop !== undefined) {
        aboveTop = clampTop(aboveTop);
    } else if (belowTop !== undefined) {
        belowTop = clampTop(belowTop);
    }
    const previousTop = currentHigher ? belowTop : aboveTop;
    const currentTop = currentHigher ? aboveTop : belowTop;

    return (
        <g className="pointer-events-none">
            {endX !== undefined && previous && previousTop !== undefined ? (
                <EndLabel
                    amount={previous.amount}
                    name={truncate(previous.name, labelChars)}
                    tone="previous"
                    top={previousTop}
                    x={endX + END_LABEL_GAP}
                />
            ) : null}
            {endX !== undefined && current && currentTop !== undefined ? (
                <EndLabel
                    amount={current.amount}
                    name={truncate(current.name, labelChars)}
                    tone="current"
                    top={currentTop}
                    x={endX + END_LABEL_GAP}
                />
            ) : null}
            {callouts.map((callout) => {
                const x = xOf(callout.point.day);
                const y = yOf(callout.point.spent);
                if (x === undefined || y === undefined) {
                    return null;
                }
                const fraction = (x - plotArea.x) / plotArea.width;
                let anchor: "start" | "middle" | "end" = "middle";
                if (fraction < CALLOUT_EDGE) {
                    anchor = "start";
                } else if (fraction > 1 - CALLOUT_EDGE) {
                    anchor = "end";
                }
                return <CalloutAnnotation anchor={anchor} callout={callout} key={callout.day} x={x} y={y} />;
            })}
        </g>
    );
}

export function PaceChart({ quiet }: { quiet: boolean }) {
    const { filters, ledger, setFilters } = useDashboard();
    const { add } = useIntlayer("dashboard");
    const { empty } = useIntlayer("dashboard-ledger");
    const copy = useIntlayer("dashboard-home");
    const names = usePaceNames();
    const date = useDateFormat();
    const categoryName = useCategoryName();
    const { money } = useDisplayFormat();
    const { open } = useAccountFlows();
    const summaryId = `pace-summary-${useId().replaceAll(":", "")}`;
    const points = spendingPace(ledger, filters.range, filters, filters.categories);
    const callouts = paceCallouts(ledger, filters.range, filters, filters.categories);
    const end = points.at(-1);
    const last = end;
    const lastDay = last?.day ?? filters.range.to;
    const compare = (end?.previous ?? 0) > 0;
    const noSpending = quiet || !end?.spent;
    const filtered = filters.accounts.length > 0 || filters.categories.length > 0;
    const current = periodOf(filters.currentKey, ledger.firstDayOfMonth);
    const month = date.month(current.key);
    const monthTitle = `${month.charAt(0).toLocaleUpperCase()}${month.slice(1)}`;

    let emptyTitle: ReactNode = copy.hero.emptyTitle;
    let emptyLine: ReactNode = copy.hero.emptyLine;
    let emptyAction: ReactNode = (
        <Button onClick={() => open({ kind: "entry" })} type="button" variant="outline">
            <HugeiconsIcon icon={Add01Icon} strokeWidth={2} />
            {add.entry}
        </Button>
    );
    if (filtered) {
        emptyTitle = empty.noResults;
        emptyLine = empty.noResultsLine;
        emptyAction = (
            <Button onClick={() => setFilters({ accounts: [], categories: [] })} type="button" variant="outline">
                {empty.clearAll}
            </Button>
        );
    } else if (quiet) {
        emptyTitle = copy.hero.quietTitle;
        emptyLine = copy.hero.quietLine;
        emptyAction =
            filters.range.key === filters.currentKey ? (
                <Button onClick={() => open({ kind: "entry" })} type="button" variant="outline">
                    <HugeiconsIcon icon={Add01Icon} strokeWidth={2} />
                    {add.entry}
                </Button>
            ) : (
                <Button onClick={() => setFilters({ period: null, range: null })} type="button" variant="outline">
                    {copy.transactions.backTo({ month: monthTitle })}
                </Button>
            );
    }

    if (noSpending) {
        return (
            <section className="min-w-0">
                <div className="flex items-center justify-between gap-3 @4xl:hidden">
                    <h2 className="text-app-compact font-semibold">{copy.pace.title}</h2>
                    <EveryDayTrigger />
                </div>
                <Empty className="py-10 @4xl:py-14">
                    <EmptyHeader>
                        <EmptyTitle className="text-app-body text-app-ink font-medium">{emptyTitle}</EmptyTitle>
                        <EmptyDescription className="text-app-label text-app-muted max-w-96">
                            {emptyLine}
                        </EmptyDescription>
                    </EmptyHeader>
                    <EmptyContent className="mt-0">{emptyAction}</EmptyContent>
                </Empty>
            </section>
        );
    }

    const maxValue = Math.max(...points.map((point) => Math.max(point.spent, point.previous)), 1);
    const ceiling = maxValue * HEADROOM;
    const lastValue = last?.spent ?? 0;
    const ticks = tickIndexes(points.length)
        .map((index) => points[index]?.day)
        .filter((day): day is string => day !== undefined);
    const firstDay = points[0]?.day;
    const config: ChartConfig = {
        spent: { label: copy.kpi.spent.value, color: "var(--color-app-trace)" },
        previous: { label: copy.pace.previous.value, color: "var(--color-app-ghost)" },
    };
    const annotationCallouts: AnnotationCallout[] = callouts.flatMap((callout) => {
        const point = calloutPoint(points, callout);
        if (!point) {
            return [];
        }
        const category = ledger.categories.get(callout.topId);
        return [
            {
                amount: money(callout.amount, ledger.currency),
                day: callout.day,
                label: category ? categoryName(category) : "",
                point,
            },
        ];
    });
    const summary = last
        ? [
              `${names.current.long} ${date.full(last.day)} ${money(last.spent, ledger.currency)}`,
              `${names.previous.long} ${date.full(last.priorDay)} ${money(last.previous, ledger.currency)}`,
              ...annotationCallouts.map((callout) => `${callout.label} ${date.full(callout.day)} ${callout.amount}`),
          ].join(". ")
        : "";
    const currentEnd: EndAnnotation | null = last
        ? { amount: money(last.spent, ledger.currency), name: names.current.short, value: last.spent }
        : null;
    const previousEnd: EndAnnotation | null =
        last && compare
            ? { amount: money(last.previous, ledger.currency), name: names.previous.short, value: last.previous }
            : null;

    return (
        <section className="min-w-0">
            <div className="flex items-center justify-between gap-3 @4xl:hidden">
                <h2 className="text-app-compact font-semibold">{copy.pace.title}</h2>
                <EveryDayTrigger />
            </div>
            <figure aria-describedby={summaryId} aria-label={copy.pace.title.value} className="m-0 min-w-0">
                <ChartContainer className="app-home-chart-in mt-2 h-[230px] w-full @4xl:h-[260px]" config={config}>
                    <LineChart data={points} margin={MARGIN}>
                        <XAxis
                            axisLine={{ stroke: "var(--color-app-rule)", strokeWidth: 1 }}
                            dataKey="day"
                            // Keeps Dec 1 and Today, dropping middle ticks that would collide on a narrow chart.
                            interval="preserveStartEnd"
                            minTickGap={12}
                            tick={PaceTick}
                            tickFormatter={(value: string) => {
                                if (value === lastDay && lastDay === ledger.today) {
                                    return copy.pace.today({ day: date.dayNumber(ledger.today) }).value;
                                }
                                const before = ticks[ticks.indexOf(value) - 1];
                                // A tick names its month when the month turns, so a quarter's axis is not bare numbers.
                                return value === firstDay || before?.slice(0, 7) !== value.slice(0, 7)
                                    ? date.day(value)
                                    : date.dayNumber(value);
                            }}
                            tickLine={false}
                            ticks={ticks}
                        />
                        <YAxis domain={[0, ceiling]} hide />
                        <ChartTooltip
                            content={
                                <ChartTooltipContent
                                    className="min-w-36"
                                    hideLabel
                                    itemCaption={(item) => {
                                        const point = pointOf(item);
                                        if (!point) {
                                            return undefined;
                                        }
                                        return date.full(item.dataKey === "previous" ? point.priorDay : point.day);
                                    }}
                                    valueFormatter={(value) => money(Number(value), ledger.currency)}
                                />
                            }
                            cursor={{ stroke: "var(--color-app-rule)", strokeDasharray: "3 3", strokeWidth: 1 }}
                        />
                        <ReferenceLine
                            stroke="var(--color-app-ghost)"
                            strokeDasharray="3 4"
                            strokeWidth={1}
                            x={lastDay}
                        />
                        {compare ? (
                            <Line
                                activeDot={false}
                                dataKey="previous"
                                dot={false}
                                isAnimationActive={false}
                                name="previous"
                                stroke="var(--color-app-ghost)"
                                strokeDasharray="4 4"
                                strokeWidth={1.5}
                                type="monotone"
                            />
                        ) : null}
                        <Line
                            activeDot={{
                                fill: "var(--color-app-trace)",
                                r: 3,
                                stroke: "var(--color-app-bg)",
                                strokeWidth: 2,
                            }}
                            dataKey="spent"
                            dot={false}
                            isAnimationActive={false}
                            name="spent"
                            stroke="var(--color-app-trace)"
                            strokeWidth={2}
                            type="monotone"
                        />
                        <ReferenceDot
                            fill="var(--color-app-trace)"
                            r={4}
                            stroke="var(--color-app-bg)"
                            strokeWidth={2}
                            x={lastDay}
                            y={lastValue}
                        />
                        <PaceAnnotations
                            callouts={annotationCallouts}
                            current={currentEnd}
                            lastDay={lastDay}
                            previous={previousEnd}
                        />
                    </LineChart>
                </ChartContainer>
                <figcaption className="sr-only" id={summaryId}>
                    {summary}
                </figcaption>
            </figure>
        </section>
    );
}
