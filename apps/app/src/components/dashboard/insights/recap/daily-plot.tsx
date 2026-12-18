import { cn } from "@/lib/utils";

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
                className="border-app-rule m-0 flex h-[110px] min-w-0 items-end gap-[3px] border-0 border-b p-0 @[900px]:h-[192px] @[900px]:gap-[7px]"
            >
                {points.map((point, index) => {
                    const selected = selectedDay === point.day;
                    let height = "0%";
                    if (max > 0 && point.spent > 0) {
                        height = `${Math.max((point.spent / max) * 100, 1.5)}%`;
                    }
                    return (
                        <button
                            aria-label={point.label}
                            aria-pressed={selected}
                            className="group focus-visible:outline-app-tint flex h-full min-w-0 flex-1 items-end justify-center rounded-t-[2px] outline-none focus-visible:outline-2 focus-visible:outline-offset-1"
                            data-inspected={selected ? "true" : undefined}
                            key={point.day}
                            onClick={() => onSelect(point.day)}
                            title={point.label}
                            type="button"
                        >
                            <span
                                aria-hidden
                                className={cn(
                                    "block w-full rounded-t-[2px] transition-opacity duration-(--duration-app-press) group-hover:opacity-80",
                                    selected && "outline-app-ink outline-2 outline-offset-1"
                                )}
                                data-recap="bar"
                                style={{ ...stepStyle(index), background: point.color, height }}
                            />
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
