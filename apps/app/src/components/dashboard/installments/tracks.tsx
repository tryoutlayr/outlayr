import { cn } from "@/lib/utils";

import { planTrack } from "./model";
import type { PlanView, TrackSegment } from "./model";

const HEIGHT = "h-2";

export function Track({
    className,
    segments,
    label,
}: {
    className?: string;
    label?: string;
    segments: readonly TrackSegment[];
}) {
    const count = segments.length;
    if (count === 0) {
        return <span aria-hidden className={cn("bg-app-strong block w-full rounded-[1px]", HEIGHT, className)} />;
    }
    const gap = count > 8 ? 1 : 3;
    const step = 320 / count;
    return (
        <span
            aria-hidden={label === undefined ? true : undefined}
            aria-label={label}
            className={cn("relative flex w-full", className)}
            role={label === undefined ? undefined : "img"}
            style={{ gap: `${gap}px` }}
        >
            {segments.map((segment, index) => {
                const fillStyle = {
                    animationDelay: `${index * step}ms`,
                    animationDuration: `${step}ms`,
                    width: `${segment.fill * 100}%`,
                };
                return (
                    <span
                        className={cn("bg-app-strong relative min-w-0 flex-1 overflow-hidden rounded-[1px]", HEIGHT)}
                        key={segment.id}
                    >
                        {segment.fill > 0 ? (
                            <span
                                className="app-ins-fill bg-app-ink absolute inset-y-0 left-0 block"
                                style={fillStyle}
                            />
                        ) : null}
                    </span>
                );
            })}
        </span>
    );
}

export function PlanTrackView({
    className,
    label,
    view,
}: {
    className?: string;
    label?: string;
    view: Pick<PlanView, "rows">;
}) {
    const track = planTrack(view);
    return <Track className={className} label={label} segments={track.segments} />;
}
