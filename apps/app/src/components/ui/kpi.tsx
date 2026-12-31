import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

/** One figure: what it counts above it, a note under it. */
function Kpi({ className, ...props }: ComponentProps<"div">) {
    return <div data-slot="kpi" className={cn("text-foreground flex w-full flex-col", className)} {...props} />;
}

function KpiHeader({ className, ...props }: ComponentProps<"div">) {
    return <div data-slot="kpi-header" className={cn("flex items-center gap-2", className)} {...props} />;
}

function KpiTitle({ className, ...props }: ComponentProps<"div">) {
    return (
        <div
            data-slot="kpi-title"
            className={cn("text-muted-foreground text-app-label min-w-0 flex-1 truncate font-medium", className)}
            {...props}
        />
    );
}

function KpiValue({ className, ...props }: ComponentProps<"div">) {
    return (
        <div
            data-slot="kpi-value"
            className={cn("text-foreground text-app-figure font-semibold tracking-tight tabular-nums", className)}
            {...props}
        />
    );
}

function KpiFooter({ className, ...props }: ComponentProps<"div">) {
    return (
        <div
            data-slot="kpi-footer"
            className={cn("text-muted-foreground text-app-caption flex items-center gap-2", className)}
            {...props}
        />
    );
}

export { Kpi, KpiFooter, KpiHeader, KpiTitle, KpiValue };
