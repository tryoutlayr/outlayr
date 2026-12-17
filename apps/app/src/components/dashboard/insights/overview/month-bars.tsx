import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

import { ChartContainer } from "@/components/ui/chart";
import { NEUTRAL_COLOR } from "@/lib/dashboard-series-ledger";

import { axisOf } from "./model";
import { usePlotMotion } from "./plot-motion";

const MARGIN = { bottom: 20, left: 2, right: 8, top: 12 };
const Y_AXIS_WIDTH = 44;

export interface MonthBar {
    key: string;
    label: string;
    value: number;
}

interface MonthBarsProps {
    bars: readonly MonthBar[];
    color: string;
    formatAxis: (value: number) => string;
    label: string;
}

/** The last months of one category (or of the period's spending), bars from zero. */
export function MonthBars({ bars, color, formatAxis, label }: MonthBarsProps) {
    const { animated, duration } = usePlotMotion();
    const max = Math.max(...bars.map((bar) => bar.value), 0);
    const axis = axisOf(max);
    const yTicks = Array.from({ length: axis.rows + 1 }, (_, index) => index * axis.step);
    const fill = color || NEUTRAL_COLOR;
    const config = { value: { color: fill, label } };
    return (
        <ChartContainer aria-label={label} className="h-full w-full" config={config}>
            <BarChart data={[...bars]} margin={MARGIN}>
                <CartesianGrid stroke="var(--color-app-rule)" vertical={false} />
                <XAxis
                    axisLine={{ stroke: "var(--color-app-rule)", strokeWidth: 1 }}
                    dataKey="label"
                    interval={0}
                    tick={{ fill: "var(--color-app-muted)", fontFamily: "var(--font-mono)", fontSize: 11 }}
                    tickLine={false}
                />
                <YAxis
                    axisLine={false}
                    domain={[0, axis.top]}
                    tick={{ fill: "var(--color-app-muted)", fontFamily: "var(--font-mono)", fontSize: 11 }}
                    tickFormatter={(value: number) => formatAxis(value)}
                    tickLine={false}
                    ticks={yTicks}
                    width={Y_AXIS_WIDTH}
                />
                <Bar
                    animationDuration={duration}
                    animationEasing="ease-out"
                    dataKey="value"
                    fill={fill}
                    isAnimationActive={animated}
                    maxBarSize={44}
                    radius={[3, 3, 0, 0]}
                />
            </BarChart>
        </ChartContainer>
    );
}
