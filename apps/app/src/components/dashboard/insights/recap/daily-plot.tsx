import { ChartHighlight, ChartSpan } from "@/components/ui/chart-motion";

import { stepStyle } from "../parts";

export interface DailyPoint {
    color: string;
    day: string;
    label: string;
    spent: number;
}

export interface DailyPlotProps {
    ariaLabel: string;
    onSelect: (day: string) => void;
    points: readonly DailyPoint[];
    selectedDay: string | null;
    ticks: readonly { key: string; label: string }[];
}

/** The month's spending by day, each bar in its top category's colour and tall from zero. */
export function DailyPlot({ ariaLabel, onSelect, points, selectedDay, ticks }: DailyPlotProps) {
    const max = Math.max(...points.map((point) => point.spent), 0);
    return (
        <div className="min-w-0">
            <fieldset
                aria-label={ariaLabel}
                className="border-app-rule relative m-0 flex h-[110px] min-w-0 items-end gap-[3px] border-0 border-b p-0 @[900px]:h-[192px] @[900px]:gap-[7px]"
            >
                <ChartHighlight
                    active={selectedDay}
                    className="outline-app-ink z-10 rounded-t-[2px] outline-2 outline-offset-1"
                    layout={points}
                />
                {points.map((point, index) => {
                    const selected = selectedDay === point.day;
                    let height = 0;
                    if (max > 0 && point.spent > 0) {
                        height = Math.max((point.spent / max) * 100, 1.5);
                    }
                    return (
                        <button
                            aria-label={point.label}
                            aria-pressed={selected}
                            className="group focus-visible:outline-app-tint relative flex h-full min-w-0 flex-1 items-end justify-center rounded-t-[2px] outline-none focus-visible:outline-2 focus-visible:outline-offset-1"
                            data-inspected={selected ? "true" : undefined}
                            key={index}
                            onClick={() => onSelect(point.day)}
                            title={point.label}
                            type="button"
                        >
                            <ChartSpan
                                aria-hidden
                                className="block w-full rounded-t-[2px] transition-opacity duration-(--duration-app-press) group-hover:opacity-80"
                                data-recap="bar"
                                dimension="height"
                                style={stepStyle(index, { background: point.color })}
                                value={height}
                            />
                            {selected ? (
                                <span
                                    aria-hidden
                                    className="pointer-events-none absolute inset-x-0 bottom-0"
                                    data-chart-active=""
                                    style={{ height: `${height}%` }}
                                />
                            ) : null}
                        </button>
                    );
                })}
            </fieldset>
            <div
                aria-hidden
                className="text-muted-foreground text-app-caption @[900px]:text-app-label flex justify-between pt-2.5 font-mono"
            >
                {ticks.map((tick) => (
                    <span key={tick.key}>{tick.label}</span>
                ))}
            </div>
        </div>
    );
}
