import type { Burndown, BurndownPoint } from "../../../../native/src/domain/budget-burndown";
import { hatchPathD } from "../../../../native/src/lib/chart-paths";
import { CHART_DASH, CHART_SCRUB, dashArray } from "../../../../native/src/theme/chart";
import { useReplica } from "./canvas";

const PAD = { bottom: 10, left: 4, right: 4, top: 10 } as const;
const THUMB_PAD = { bottom: 4, left: 4, right: 4, top: 4 } as const;
// Round only when serialising, so paths, fills and clips share the same edges.
const roundCoord = (value: number) => Math.round(value * 100) / 100;

type Pad = typeof PAD | typeof THUMB_PAD;

const PAINT = {
    actual: 2.2,
    axis: 1.6,
    hatch: 1.6,
    hatchAlpha: 0.55,
    ideal: 1,
    markerAlpha: 0.55,
    projection: 1.6,
    runway: { radius: 3.4, width: 2 },
    surplusAlpha: 0.07,
} as const;

interface Plot {
    plotBottom: number;
    plotLeft: number;
    plotRight: number;
    plotTop: number;
    x: (day: number) => number;
    y: (value: number) => number;
    zeroY: number;
}

function makePlot(burndown: Burndown, limit: number, width: number, height: number, pad: Pad): Plot {
    const plotLeft = pad.left;
    const plotRight = width - pad.right;
    const span = Math.max(1, burndown.totalDays - 1);
    const candidates = [limit, 0, ...burndown.points.map((point) => point.balance)];
    if (burndown.projectedBalance != null) {
        candidates.push(burndown.projectedBalance);
    }
    const rawTop = Math.max(...candidates);
    const rawBottom = Math.min(...candidates);
    const range = Math.max(1, rawTop - rawBottom);
    const plotTop = pad.top;
    const plotBottom = height - pad.bottom;
    const y = (value: number) => {
        const clamped = Math.min(rawTop, Math.max(rawBottom, value));
        return plotTop + ((rawTop - clamped) / range) * (plotBottom - plotTop);
    };
    return {
        plotBottom,
        plotLeft,
        plotRight,
        plotTop,
        x: (day) => plotLeft + ((day - 1) / span) * (plotRight - plotLeft),
        y,
        zeroY: y(0),
    };
}

function actualPathD(burndown: Burndown, limit: number, plot: Plot): string {
    const parts = [`M ${roundCoord(plot.x(1))} ${roundCoord(plot.y(limit))}`];
    let previous = limit;
    for (const point of burndown.points) {
        parts.push(
            `L ${roundCoord(plot.x(point.day))} ${roundCoord(plot.y(previous))}`,
            `L ${roundCoord(plot.x(point.day))} ${roundCoord(plot.y(point.balance))}`
        );
        previous = point.balance;
    }
    return parts.join(" ");
}

function deficitPathD(burndown: Burndown, plot: Plot, last: BurndownPoint, crossX: number): string {
    const tail =
        burndown.projectedBalance == null
            ? `L ${roundCoord(plot.x(last.day))} ${roundCoord(plot.zeroY)}`
            : `L ${roundCoord(plot.x(burndown.totalDays))} ${roundCoord(plot.y(burndown.projectedBalance))} L ${roundCoord(plot.x(burndown.totalDays))} ${roundCoord(plot.zeroY)}`;
    return `M ${roundCoord(crossX)} ${roundCoord(plot.zeroY)} L ${roundCoord(crossX)} ${roundCoord(plot.y(last.balance))} L ${roundCoord(plot.x(last.day))} ${roundCoord(plot.y(last.balance))} ${tail} Z`;
}

function clipId(geometry: string) {
    let hash = 5381;
    for (const char of geometry) {
        hash = (hash * 33 + (char.codePointAt(0) ?? 0)) % 2_147_483_647;
    }
    return `app-burndown-${hash.toString(36)}-`;
}

interface BurndownChartProps {
    burndown: Burndown;
    height: number;
    limit: number;
    name: string;
    thumbnail?: boolean;
    width: number;
}

export function BurndownChart({ burndown, height, limit, name, thumbnail = false, width }: BurndownChartProps) {
    const { slot, theme } = useReplica();
    const plot = makePlot(burndown, limit, width, height, thumbnail ? THUMB_PAD : PAD);
    const last = burndown.points.at(-1);
    const actual = actualPathD(burndown, limit, plot);
    const projected = burndown.projectedBalance;
    const runwayX = burndown.runwayDay == null ? null : plot.x(burndown.runwayDay);
    const deficit = runwayX != null && last ? deficitPathD(burndown, plot, last, runwayX) : null;
    const id = clipId(`${slot} ${theme} ${name} ${width} ${height} ${roundCoord(plot.zeroY)} ${deficit ?? ""}`);
    const clip = { above: `${id}above`, below: `${id}below`, deficit: `${id}deficit` };
    return (
        <svg height={height} viewBox={`0 0 ${width} ${height}`} width={width}>
            <defs>
                <clipPath id={clip.above}>
                    <rect height={roundCoord(plot.zeroY)} width={width} x={0} y={0} />
                </clipPath>
                <clipPath id={clip.below}>
                    <rect height={roundCoord(height - plot.zeroY)} width={width} x={0} y={roundCoord(plot.zeroY)} />
                </clipPath>
                {deficit ? (
                    <clipPath id={clip.deficit}>
                        <path d={deficit} />
                    </clipPath>
                ) : null}
            </defs>
            <path
                d={`${actual} L ${roundCoord(plot.x(last?.day ?? 1))} ${roundCoord(plot.zeroY)} L ${roundCoord(plot.x(1))} ${roundCoord(plot.zeroY)} Z`}
                fill="var(--foreground)"
                fillOpacity={PAINT.surplusAlpha}
            />
            {deficit ? (
                <path
                    clipPath={`url(#${clip.deficit})`}
                    d={hatchPathD(width, height)}
                    fill="none"
                    stroke="var(--over-budget)"
                    strokeOpacity={PAINT.hatchAlpha}
                    strokeWidth={PAINT.hatch}
                />
            ) : null}
            <path
                d={`M ${roundCoord(plot.x(1))} ${roundCoord(plot.y(limit))} L ${roundCoord(plot.x(burndown.totalDays))} ${roundCoord(plot.y(0))}`}
                fill="none"
                stroke="var(--muted)"
                strokeDasharray={dashArray(CHART_DASH.reference)}
                strokeWidth={PAINT.ideal}
            />
            <path
                clipPath={`url(#${clip.above})`}
                d={actual}
                fill="none"
                stroke="var(--foreground)"
                strokeWidth={PAINT.actual}
            />
            <path
                clipPath={`url(#${clip.below})`}
                d={actual}
                fill="none"
                stroke="var(--over-budget)"
                strokeWidth={PAINT.actual}
            />
            {last && projected != null ? (
                <path
                    d={`M ${roundCoord(plot.x(last.day))} ${roundCoord(plot.y(last.balance))} L ${roundCoord(plot.x(burndown.totalDays))} ${roundCoord(plot.y(projected))}`}
                    fill="none"
                    stroke={projected < 0 ? "var(--over-budget)" : "var(--muted)"}
                    strokeDasharray={dashArray(CHART_DASH.projection)}
                    strokeWidth={PAINT.projection}
                />
            ) : null}
            <path
                d={`M ${roundCoord(plot.plotLeft)} ${roundCoord(plot.zeroY)} L ${roundCoord(plot.plotRight)} ${roundCoord(plot.zeroY)}`}
                fill="none"
                stroke="var(--foreground)"
                strokeWidth={PAINT.axis}
            />
            {runwayX == null ? null : (
                <circle
                    cx={roundCoord(runwayX)}
                    cy={roundCoord(plot.zeroY)}
                    fill="none"
                    r={PAINT.runway.radius}
                    stroke="var(--over-budget)"
                    strokeWidth={PAINT.runway.width}
                />
            )}
            {last ? (
                <>
                    <path
                        d={`M ${roundCoord(plot.x(last.day))} ${roundCoord(plot.plotTop - CHART_SCRUB.ruleOvershoot)} L ${roundCoord(plot.x(last.day))} ${roundCoord(plot.plotBottom + CHART_SCRUB.ruleOvershoot)}`}
                        fill="none"
                        stroke="var(--foreground)"
                        strokeOpacity={PAINT.markerAlpha}
                        strokeWidth={CHART_SCRUB.ruleWidth}
                    />
                    <circle
                        cx={roundCoord(plot.x(last.day))}
                        cy={roundCoord(plot.y(last.balance))}
                        fill={last.balance < 0 ? "var(--over-budget)" : "var(--foreground)"}
                        r={CHART_SCRUB.dotRadius}
                    />
                </>
            ) : null}
        </svg>
    );
}
