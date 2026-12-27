import { wallNoon } from "@outlayr/money/ledger-zone";
import { LANGUAGES } from "@outlayr/shared/i18n";
import { useLocale } from "react-intlayer";
import { Line, LineChart, ReferenceLine, XAxis, YAxis } from "recharts";
import type { XAxisTickContentProps } from "recharts";

import { useDateFormat, useWholeMoney } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { chartLine, ChartContainer, ChartPoint, ChartTooltip } from "@/components/ui/chart";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { cn } from "@/lib/utils";

import { EdgeTick } from "../chart-tick";
import { tickIndexes } from "../chart-ticks";
import { niceDomain } from "./model";
import type { WorthRange } from "./model";

const TINT = "var(--color-app-tint)";
export const Y_LABEL = "text-app-micro flex justify-end overflow-visible font-mono tabular-nums";
const MONTHLY_TICKS = 12;
const DAILY_TICKS = 5;
const THOUSAND = 1000;
const FINE_STEP = 100;
const STEPS = 3;

export interface WorthDatum {
    [key: string]: number | string;
    day: string;
    value: number;
}

export function useMonthShort() {
    const { locale } = useLocale();
    const { date } = LANGUAGES[locale];
    const short = new Intl.DateTimeFormat(date === "en-GB" ? "en-US" : date, {
        month: "short",
        timeZone: "UTC",
    });
    return (day: string) => short.format(wallNoon(day)).replace(".", "");
}

function WorthTick(props: XAxisTickContentProps) {
    // The lens draws its picture of the chart without the page's classes or variables.
    return <EdgeTick {...props} style={{ fontSize: "var(--text-app-caption, 12px)" }} />;
}

function InsetTick(props: XAxisTickContentProps) {
    return <EdgeTick {...props} inset style={{ fontSize: "var(--text-app-caption, 12px)" }} />;
}

/** Keeps the whole lens on a phone's screen when it stands on the first or the last point. */
const LENS_INSET = { left: 20, right: 14 };

/** One series over time: a line with dashed rules and a tooltip, in the shadcn chart. */
export function WorthChart({
    aspectRatio,
    checked,
    className,
    color = TINT,
    currency,
    data,
    label,
    lens = false,
    range,
    valueAxis = true,
}: {
    aspectRatio?: number;
    /** Defaults to the user accent; net worth passes its own role. */
    color?: string;
    /** A dashed rule on the row the account was last checked, when that row is in range. */
    checked?: { index: number; label: string } | null;
    className?: string;
    /** Defaults to the main currency. */
    currency?: string;
    data: readonly WorthDatum[];
    label: string;
    /** Magnifies the line under the pointer. */
    lens?: boolean;
    range: WorthRange;
    /** Hidden grid-only model for the net worth chart; history keeps its value labels. */
    valueAxis?: boolean;
}) {
    const { ledger } = useDashboard();
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const month = useMonthShort();
    const shownIn = currency ?? ledger.currency;
    const { compact, whole } = useWholeMoney(shownIn);
    const monthly = range !== "month" && range !== "quarter";
    const domain = niceDomain(data.map((datum) => datum.value));
    const [floor, top] = domain;
    const grid = [floor, (floor + top) / 2, top];
    const ticks = tickIndexes(data.length, monthly ? MONTHLY_TICKS : DAILY_TICKS)
        .map((index) => data[index]?.day)
        .filter((day): day is string => day !== undefined)
        // An account's history opens on the day before its first month end, which would name that month twice.
        .filter((day, index, days) => !monthly || day.slice(0, 7) !== days[index - 1]?.slice(0, 7));
    const formatTick = (value: string) => (monthly ? month(value) : date.day(value));
    const axis = (value: number) => {
        // Steps under a hundred would round to the same compact label twice.
        if ((top - floor) / STEPS < FINE_STEP) {
            return whole(value);
        }
        return Math.abs(value) >= THOUSAND
            ? compact(value).replace(/(\.\d)?K$/u, (_, tenth) => `${tenth ?? ".0"}k`)
            : compact(value);
    };
    const checkedDay = checked && checked.index >= 0 ? data[checked.index]?.day : undefined;
    return (
        <div className={cn("w-full min-w-0", className)} style={className ? undefined : { aspectRatio }}>
            <ChartContainer aria-label={label} className="h-full w-full" config={{ value: { color, label } }}>
                <LineChart
                    data={data.map((datum) => ({ ...datum }))}
                    margin={{ bottom: 4, left: valueAxis ? 0 : 2, right: 8, top: 8 }}
                >
                    <XAxis
                        axisLine={false}
                        dataKey="day"
                        interval={0}
                        padding={lens ? LENS_INSET : undefined}
                        tick={lens ? InsetTick : WorthTick}
                        tickFormatter={formatTick}
                        tickLine={false}
                        ticks={ticks}
                    />
                    <YAxis
                        axisLine={false}
                        className={Y_LABEL}
                        domain={domain}
                        hide={!valueAxis}
                        tickFormatter={(value) => axis(Number(value))}
                        tickLine={false}
                        ticks={grid}
                        width={valueAxis ? 48 : 1}
                    />
                    {grid.map((line) => (
                        <ReferenceLine
                            key={line}
                            stroke="var(--color-app-rule)"
                            strokeDasharray="3 4"
                            strokeWidth={1}
                            y={line}
                        />
                    ))}
                    {checkedDay ? (
                        <ReferenceLine
                            label={checked?.label}
                            stroke="var(--color-app-ghost)"
                            strokeDasharray="3 4"
                            x={checkedDay}
                        />
                    ) : null}
                    <ChartTooltip
                        className="min-w-36"
                        color={color}
                        hideLabel
                        itemCaption={(item) => {
                            // SAFETY: Recharts puts each Line's data row object in payload.
                            const datum = item.payload as WorthDatum | undefined;
                            return datum ? date.full(datum.day) : undefined;
                        }}
                        lens={lens ? data.map((datum) => `${datum.day} ${datum.value}`).join(",") + shownIn : undefined}
                        valueFormatter={(value) => money(Number(value), shownIn)}
                    />
                    <Line
                        {...chartLine()}
                        dataKey="value"
                        dot={<ChartPoint fill={color} />}
                        name="value"
                        stroke={color}
                        strokeWidth={2}
                        type="linear"
                    />
                </LineChart>
            </ChartContainer>
        </div>
    );
}
