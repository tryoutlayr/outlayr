import { useId, useState } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useNumberLocale } from "@/lib/exchange-locale";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { moneyFormatter } from "@/lib/money-format";
import { stretch } from "@/lib/svg-stretch";

import { useDateFormat, useMonthYear, useWholeMoney } from "./format";
import type { PacePoint } from "./pace";

const GRID = [4, 3, 2, 1, 0];
const INTERVALS = 4;
const PERCENT = 100;
const WIDTH = 1000;
const TICK_COUNT = 7;
const COMPACT_TICKS = 3;

function axisStep(maximum: number) {
    const target = maximum / INTERVALS;
    const power = 10 ** Math.floor(Math.log10(target || 1));
    return ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((step) => step * power >= target) ?? 10) * power;
}

const xAt = (index: number, last: number) => (last ? index / last : 0.5);
const yAt = (amount: number, ceiling: number) => PERCENT * (1 - amount / ceiling);

interface PlotProps {
    ceiling: number;
    compare: boolean;
    points: readonly PacePoint[];
}

function Lines({ ceiling, compare, points }: PlotProps) {
    const gradient = useId();
    const line = (key: "spent" | "previous") =>
        points
            .map(
                (point, index) =>
                    `${index ? "L" : "M"}${(xAt(index, points.length - 1) * WIDTH).toFixed(1)} ${yAt(point[key], ceiling).toFixed(2)}`
            )
            .join(" ");
    const current = line("spent");
    return (
        <svg
            aria-hidden
            className="app-chart-in absolute inset-0 size-full overflow-visible"
            color="var(--color-app-trace)"
            preserveAspectRatio="none"
            ref={stretch}
            viewBox={`0 0 ${WIDTH} ${PERCENT}`}
        >
            <defs>
                <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
                    <stop stopColor="currentColor" stopOpacity={0.16} />
                    <stop offset="100%" stopColor="currentColor" stopOpacity={0.007} />
                </linearGradient>
            </defs>
            {points.length > 1 ? <path d={`${current} L${WIDTH} 100 L0 100 Z`} fill={`url(#${gradient})`} /> : null}
            {compare ? (
                <path
                    d={line("previous")}
                    fill="none"
                    stroke="var(--color-app-ghost)"
                    strokeDasharray="5 4"
                    strokeWidth={1.8}
                    vectorEffect="non-scaling-stroke"
                />
            ) : null}
            <path
                d={current}
                fill="none"
                stroke="currentColor"
                strokeLinejoin="round"
                strokeWidth={2.5}
                vectorEffect="non-scaling-stroke"
            />
        </svg>
    );
}

function Dates({ points }: { points: readonly PacePoint[] }) {
    const date = useDateFormat();
    const monthYear = useMonthYear();
    const longRange = (points.at(-1)?.number ?? 0) > 366;
    const ticks = (max: number) => {
        const count = Math.min(max, points.length);
        return Array.from({ length: count }, (_, i) => {
            const index = Math.round(xAt(i, count - 1) * (points.length - 1));
            const point = points[index];
            if (!point) {
                return null;
            }
            const x = xAt(index, points.length - 1) * PERCENT;
            const shift = i === 0 || i === count - 1 ? x : PERCENT / 2;
            return (
                <span
                    className="absolute whitespace-nowrap"
                    key={point.day}
                    style={{ left: `${x}%`, transform: `translateX(-${shift}%)` }}
                >
                    {longRange ? monthYear(point.day) : date.day(point.day)}
                </span>
            );
        });
    };
    return (
        <div aria-hidden className="dash-figure text-app-caption text-app-muted absolute inset-x-0 top-full mt-3">
            <div className="@xl:hidden">{ticks(COMPACT_TICKS)}</div>
            <div className="hidden @xl:block">{ticks(longRange ? 5 : TICK_COUNT)}</div>
        </div>
    );
}

function Cursor({ ceiling, compare, points }: PlotProps) {
    const { ledger } = useDashboard();
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const copy = useIntlayer("dashboard-home").pace;
    const [position, setPosition] = useState<number | null>(null);
    const last = points.length - 1;
    const index = Math.min(position ?? last, last);
    const point = points[index];
    if (!point) {
        return null;
    }
    const x = xAt(index, last) * PERCENT;
    const rows = [
        { color: "bg-app-trace", day: point.day, amount: point.spent },
        ...(compare ? [{ color: "bg-app-ghost", day: point.priorDay, amount: point.previous }] : []),
    ].map((row) => ({ ...row, label: date.full(row.day), value: money(row.amount, ledger.currency) }));
    return (
        <>
            <input
                aria-label={copy.title.value}
                aria-valuetext={rows.map((row) => `${row.label} ${row.value}`).join(", ")}
                className="absolute inset-0 size-full cursor-crosshair touch-pan-y opacity-0"
                dir="ltr"
                min={0}
                max={last}
                type="range"
                value={index}
                onChange={(event) => setPosition(event.currentTarget.valueAsNumber)}
                onFocus={() => setPosition((current) => current ?? last)}
                onBlur={() => setPosition(null)}
                onKeyDown={(event) => {
                    if (event.key === "Escape") {
                        setPosition(null);
                    }
                }}
                onPointerMove={(event) => {
                    const box = event.currentTarget.getBoundingClientRect();
                    const fraction = (event.clientX - box.left) / box.width;
                    setPosition(Math.round(Math.max(0, Math.min(1, fraction)) * last));
                }}
                onPointerLeave={(event) => {
                    if (event.pointerType === "mouse") {
                        setPosition(null);
                    }
                }}
            />
            <div aria-hidden className="pointer-events-none absolute inset-y-0" style={{ left: `${x}%` }}>
                {position === null ? null : <div className="border-app-ghost h-full border-l border-dashed" />}
                {rows.map((row) => (
                    <span
                        className={`border-app-group absolute size-3 -translate-1/2 rounded-full border-2 ${row.color}`}
                        key={row.day}
                        style={{ top: `${yAt(row.amount, ceiling)}%` }}
                    />
                ))}
            </div>
            {position === null ? null : (
                <div
                    aria-hidden
                    className="rounded-app-md border-app-rule bg-app-group text-app-caption pointer-events-none absolute z-10 w-max max-w-full border px-3 py-2.5 shadow-(--shadow-app-panel)"
                    style={{
                        left: `${x}%`,
                        transform: `translateX(-${x}%)`,
                        ...(Math.max(point.spent, point.previous) > ceiling / 2 ? { bottom: 0 } : { top: 0 }),
                    }}
                >
                    <strong className="font-semibold">{copy.day({ day: point.number })}</strong>
                    {rows.map((row) => (
                        <div className="mt-1 flex flex-wrap items-center gap-x-2" key={row.day}>
                            <span className={`size-2 rounded-full ${row.color}`} />
                            <span className="text-app-muted">{row.label}</span>
                            <span className="dash-figure ms-auto font-medium">{row.value}</span>
                        </div>
                    ))}
                </div>
            )}
        </>
    );
}

export function PaceChart({ compare, points }: Omit<PlotProps, "ceiling">) {
    const { ledger } = useDashboard();
    const { whole, compact } = useWholeMoney(ledger.currency);
    const numberLocale = useNumberLocale();
    const high = Math.max(...points.map((point) => Math.max(point.previous, point.spent)));
    const step = axisStep(high);
    const ceiling = step * INTERVALS;
    const label = (amount: number) => {
        if (step < 1 || !Number.isInteger(step)) {
            return moneyFormatter(numberLocale, {
                currency: ledger.currency,
                maximumSignificantDigits: 4,
                style: "currency",
            }).format(amount);
        }
        const value = whole(amount);
        return value.length > 9 ? compact(amount) : value;
    };
    return (
        <div className="@container mt-4">
            <div className="flex h-32 gap-3 pe-1.5 pt-1 pb-7 @md:h-[221px]">
                <div
                    aria-hidden
                    className="dash-figure text-app-caption text-app-muted hidden flex-col justify-between text-right @md:flex"
                >
                    {GRID.map((tick) => (
                        <span className="h-0 leading-none" key={tick}>
                            <span className="block -translate-y-1/2">{label(tick * step)}</span>
                        </span>
                    ))}
                </div>
                <div className="has-focus-visible:outline-app-tint relative min-w-0 flex-1 has-focus-visible:outline-2 has-focus-visible:outline-offset-4">
                    <div aria-hidden className="absolute inset-0 flex flex-col justify-between">
                        {GRID.map((tick) => (
                            <div className="border-app-rule border-t border-dashed last:border-solid" key={tick} />
                        ))}
                    </div>
                    <Lines ceiling={ceiling} compare={compare} points={points} />
                    <Dates points={points} />
                    <Cursor ceiling={ceiling} compare={compare} points={points} />
                </div>
            </div>
        </div>
    );
}
