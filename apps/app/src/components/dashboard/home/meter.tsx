import type { CSSProperties } from "react";

import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

export function Meter({
    className,
    color,
    index = 0,
    label,
    value,
}: {
    className?: string;
    color: string;
    index?: number;
    label?: string;
    value: number;
}) {
    // SAFETY: --bar and --i are CSS custom properties the meter's styles read; CSSProperties does not list them.
    const style = { "--bar": color, "--i": index } as CSSProperties;
    const clamped = Math.max(0, Math.min(100, value));
    return (
        <Progress
            aria-label={label}
            className={cn(
                "app-home-meter [&>[data-slot=progress-track]]:bg-app-track block w-full gap-0 [&_[data-slot=progress-indicator]]:rounded-full [&_[data-slot=progress-indicator]]:bg-(--bar) [&>[data-slot=progress-track]]:h-[3px] [&>[data-slot=progress-track]]:rounded-full",
                className
            )}
            style={style}
            value={clamped}
        />
    );
}
