import { useDateFormat } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { addDays } from "@/lib/ledger";
import type { RecurringModel } from "@/lib/recurring";
import { cn } from "@/lib/utils";

import { upcomingView } from "./agenda";
import { useDay } from "./parts";

const DAYS = 14;
const TRAILING = DAYS - 1;

export function DateStrip({
    model,
    onPick,
    selectedDay,
}: {
    model: RecurringModel;
    onPick: (day: string) => void;
    selectedDay: string;
}) {
    const { ledger } = useDashboard();
    const days = useDay();
    const date = useDateFormat();
    const { rows } = upcomingView(model, ledger);
    const earliest = rows.reduce<string | null>(
        (first, row) => (first === null || row.charge.day < first ? row.charge.day : first),
        null
    );
    const floor = addDays(ledger.today, -TRAILING);
    let start = ledger.today;
    if (earliest !== null && earliest < start) {
        start = earliest < floor ? floor : earliest;
    }
    const activeDays = new Set(rows.map((row) => row.charge.day));
    const strip = Array.from({ length: DAYS }, (_, index) => addDays(start, index));
    return (
        <div className="border-app-rule flex min-w-0 items-center border-s py-2 ps-5 @max-[47.99rem]:hidden">
            <div className="grid w-full grid-cols-[repeat(14,minmax(0,1fr))] gap-1 @min-[64rem]:gap-3">
                {strip.map((day) => {
                    const marked = activeDays.has(day);
                    const late = marked && day < ledger.today;
                    const selected = day === selectedDay;
                    return (
                        <button
                            aria-label={`${days.weekday(day)} ${date.full(day)}`}
                            aria-pressed={selected}
                            className={cn(
                                "focus-visible:outline-app-tint rounded-app-md hover:bg-app-hover flex h-[70px] min-w-0 flex-col items-center justify-center gap-1.5 text-center transition-[background-color,box-shadow,color] duration-(--duration-app-press) ease-(--ease-app-dissolve) outline-none focus-visible:outline-2 focus-visible:outline-offset-2 [[skullet-loading]_&]:overflow-clip [[skullet-loading]_&]:shadow-none! [[skullet-loading]_&]:ring-0!",
                                selected && "ring-app-tint ring-1 ring-inset",
                                late && "text-app-danger-text"
                            )}
                            data-flow={`strip:${day}`}
                            key={day}
                            onClick={() => onPick(day)}
                            type="button"
                        >
                            <span
                                className={cn(
                                    "dash-figure text-app-caption leading-4",
                                    late ? "text-app-danger-text" : "text-muted-foreground"
                                )}
                            >
                                {days.weekdayShort(day).slice(0, 2)}
                            </span>
                            <span
                                className={cn(
                                    "dash-figure text-app-caption leading-4 font-medium",
                                    late ? "text-app-danger-text" : "text-app-ink"
                                )}
                            >
                                {Number(day.slice(8, 10))}
                            </span>
                            <span
                                aria-hidden
                                className={cn(
                                    "block size-[5px] rounded-full",
                                    !marked && "opacity-0",
                                    marked && (late ? "bg-app-danger-text" : "bg-app-ink")
                                )}
                            />
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
