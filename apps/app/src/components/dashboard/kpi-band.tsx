import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/lib/utils";

export function KpiBand({ children, className, ...props }: ComponentProps<"dl">) {
    return (
        <dl className={cn("grid min-w-0 border-b", className)} {...props}>
            {children}
        </dl>
    );
}

export function KpiCell({
    className,
    labelClassName,
    label,
    note,
    noteClassName,
    value,
    valueClassName,
}: {
    className?: string;
    labelClassName?: string;
    label: ReactNode;
    note?: ReactNode;
    noteClassName?: string;
    value: ReactNode;
    valueClassName?: string;
}) {
    return (
        <div className={cn("flex min-w-0 flex-col py-3", className)}>
            <dt className={cn("text-app-label text-muted-foreground min-w-0 font-medium", labelClassName)}>{label}</dt>
            <dd className={cn("dash-figure text-app-figure block font-medium whitespace-nowrap", valueClassName)}>
                {value}
            </dd>
            {note === undefined || note === null ? null : (
                <dd className={cn("text-muted-foreground text-app-caption min-w-0", noteClassName)}>{note}</dd>
            )}
        </div>
    );
}
