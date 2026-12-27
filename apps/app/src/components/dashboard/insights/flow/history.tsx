import { useBox } from "@outlayr/shared/use-box";

import { ChartPath, ChartDot } from "@/components/ui/chart-motion";
import { useViewport } from "@/lib/viewport";

export interface HistoryPoint {
    label: string;
    value: number;
}

function linePathOf(points: readonly HistoryPoint[], width: number, height: number) {
    const padX = 6;
    const padY = 8;
    const max = Math.max(...points.map((point) => point.value), 0);
    const count = points.length;
    const coords = points.map((point, index) => ({
        x: count <= 1 ? padX : padX + (index / (count - 1)) * (width - padX * 2),
        y: max <= 0 ? height - padY : height - padY - (point.value / max) * (height - padY * 2),
    }));
    const path = coords.map((point, index) => `${index === 0 ? "M" : "L"}${point.x} ${point.y}`).join("");
    return { coords, path };
}

/** A small line through recent periods, with the latest point emphasised. */
export function HistoryLine({
    color,
    formatAmount,
    label,
    points,
}: {
    color: string;
    formatAmount: (value: number) => string;
    label: string;
    points: readonly HistoryPoint[];
}) {
    const phone = useViewport({ below: 48 });
    const [ref, box] = useBox<HTMLDivElement>({ height: 0, width: phone ? 320 : 520 });
    const width = Math.max(box.width, phone ? 280 : 320);
    const height = 96;
    const { coords, path } = linePathOf(points, width, height);
    const lastIndex = coords.length - 1;
    return (
        <div className="min-w-0" ref={ref}>
            <svg aria-label={label} className="block" height={height} role="img" width={width}>
                {path === "" ? null : (
                    <ChartPath
                        d={path}
                        fill="none"
                        stroke={color}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                    />
                )}
                {coords.map((point, index) => (
                    <ChartDot cx={point.x} cy={point.y} fill={color} key={index} r={index === lastIndex ? 4.5 : 2.6} />
                ))}
            </svg>
            <div className="text-muted-foreground text-app-caption mt-1 flex justify-between gap-2">
                {points.map((point, index) => (
                    <span className={index === lastIndex ? "text-app-ink font-medium" : undefined} key={point.label}>
                        {point.label}
                    </span>
                ))}
            </div>
            <span className="sr-only">
                {points.map((point) => `${point.label}: ${formatAmount(point.value)}`).join(", ")}
            </span>
        </div>
    );
}
