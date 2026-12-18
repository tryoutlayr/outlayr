import { Progress as ProgressPrimitive } from "@base-ui/react/progress";

import { cn } from "@/lib/utils";

function Progress({ className, children, value, min = 0, max = 100, ...props }: ProgressPrimitive.Root.Props) {
    const fill = value == null || max <= min ? null : Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));
    return (
        <ProgressPrimitive.Root
            value={value}
            min={min}
            max={max}
            data-slot="progress"
            className={cn("flex flex-wrap gap-3", className)}
            {...props}
        >
            {children}
            <ProgressTrack>
                <ProgressIndicator fill={fill} />
            </ProgressTrack>
        </ProgressPrimitive.Root>
    );
}

function ProgressTrack({ className, ...props }: ProgressPrimitive.Track.Props) {
    return (
        <ProgressPrimitive.Track
            className={cn("bg-muted relative flex h-1 w-full items-center overflow-x-hidden rounded-full", className)}
            data-slot="progress-track"
            {...props}
        />
    );
}

// Full width, slid back by the unfilled share: a new value moves the bar on the compositor, no width relayout.
function ProgressIndicator({
    className,
    fill = null,
    style,
    ...props
}: ProgressPrimitive.Indicator.Props & { fill?: number | null }) {
    return (
        <ProgressPrimitive.Indicator
            data-slot="progress-indicator"
            className={cn(
                "bg-primary h-full transition-[translate] duration-(--duration-app-dissolve) ease-(--ease-app-dissolve)",
                fill != null && "-translate-x-(--progress-gap) rtl:translate-x-(--progress-gap)",
                className
            )}
            style={fill == null ? style : { ...style, "--progress-gap": `${100 - fill}%`, width: "100%" }}
            {...props}
        />
    );
}

function ProgressLabel({ className, ...props }: ProgressPrimitive.Label.Props) {
    return (
        <ProgressPrimitive.Label
            className={cn("text-sm font-medium", className)}
            data-slot="progress-label"
            {...props}
        />
    );
}

function ProgressValue({ className, ...props }: ProgressPrimitive.Value.Props) {
    return (
        <ProgressPrimitive.Value
            className={cn("text-muted-foreground ml-auto text-sm tabular-nums", className)}
            data-slot="progress-value"
            {...props}
        />
    );
}

export { Progress, ProgressTrack, ProgressIndicator, ProgressLabel, ProgressValue };
