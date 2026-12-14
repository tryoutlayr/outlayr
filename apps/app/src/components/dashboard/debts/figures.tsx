import type { ComponentProps, ReactNode } from "react";

import { Empty } from "@/components/dashboard/home/empty";

const STAT = "min-w-0 flex-col gap-1 rounded-app-xl border bg-card px-3.5 py-3 @[42rem]:px-4 @[42rem]:py-3.5";

export function Stats({ children }: { children: ReactNode }) {
    return <div className="grid grid-cols-2 gap-2.5 @[42rem]:grid-cols-3 @[42rem]:gap-3.5">{children}</div>;
}

export function Stat({
    compactHidden = false,
    label,
    note,
    tone = "",
    value,
}: {
    compactHidden?: boolean;
    label: ReactNode;
    note: ReactNode;
    tone?: string;
    value: ReactNode;
}) {
    return (
        <div className={`${STAT} ${compactHidden ? "hidden @[42rem]:flex" : "flex"}`}>
            <span className="text-muted-foreground text-app-caption min-w-0 wrap-anywhere">{label}</span>
            <span
                className={`dash-figure text-app-label @[24rem]:text-app-title @[42rem]:text-app-figure font-semibold wrap-anywhere tabular-nums ${tone}`}
            >
                {value}
            </span>
            <span className="text-muted-foreground text-app-caption min-w-0 leading-5 wrap-anywhere">{note}</span>
        </div>
    );
}

export function Progress({
    className = "",
    label,
    share,
    tone = "bg-app-tint",
}: {
    className?: string;
    label: string;
    share: number;
    tone?: string;
}) {
    const percent = Math.round(Math.max(0, Math.min(1, share)) * 100);
    return (
        <span className={`flex min-w-0 items-center gap-2.5 ${className}`}>
            <span aria-hidden className="bg-app-fill flex h-2 min-w-0 flex-1 overflow-hidden rounded-full">
                <i className={`app-segment-in block h-full rounded-full ${tone}`} style={{ width: `${percent}%` }} />
            </span>
            <span className="dash-figure text-muted-foreground text-app-caption w-8 shrink-0 text-end tabular-nums">
                <span className="sr-only">{label} </span>
                {percent}%
            </span>
        </span>
    );
}

export function EmptyList(props: ComponentProps<typeof Empty>) {
    return (
        <>
            <div className="hidden @[42rem]:block">
                <Empty {...props} kind="list" />
            </div>
            <div className="@[42rem]:hidden">
                <Empty
                    {...props}
                    action={props.action ? <div className="flex min-w-0 flex-col gap-2">{props.action}</div> : null}
                    kind="dock"
                />
            </div>
        </>
    );
}
