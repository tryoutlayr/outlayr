import type { ReactNode } from "react";

import { useChargeMoney } from "./parts";

/** A tray with its count beside the title and a quiet figure, the action or both at the end. */
export function SideCard({
    action,
    aside,
    children,
    count,
    foot,
    title,
}: {
    action?: ReactNode;
    aside?: ReactNode;
    children: ReactNode;
    count?: number;
    foot?: ReactNode;
    title: ReactNode;
}) {
    return (
        <section className="border-app-rule bg-app-group rounded-app-xl min-w-0 border">
            <header className="border-app-rule flex flex-row items-center gap-2 border-b px-5 py-3">
                <h2 className="text-app-title flex min-w-0 items-center gap-2.5 font-semibold whitespace-nowrap">
                    {title}
                    {count === undefined ? null : (
                        <span className="dash-figure bg-app-tint/12 text-app-tint text-app-caption rounded-md px-1.5 leading-5 font-medium">
                            {count}
                        </span>
                    )}
                </h2>
                <span className="ms-auto flex items-center">
                    {aside ? <span className="dash-figure text-muted-foreground text-app-label">{aside}</span> : null}
                    {action}
                </span>
            </header>
            <div className="px-5 py-2">{children}</div>
            {foot ? <div className="text-muted-foreground text-app-label border-t px-5 py-3">{foot}</div> : null}
        </section>
    );
}

export function Foot({ children }: { children: ReactNode }) {
    return (
        <div className="text-muted-foreground text-app-label mt-auto flex flex-wrap items-center gap-2 py-3.5 ps-4 pe-6">
            {children}
        </div>
    );
}

/** A table's group row, kept for All. */
export function SectionHeader({
    count,
    income,
    spend,
    title,
    tone = "text-muted-foreground",
}: {
    count: number;
    income?: number;
    spend?: number;
    title: ReactNode;
    tone?: string;
}) {
    const cash = useChargeMoney();
    return (
        <div className="bg-muted/35 flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1 border-b px-4 py-1">
            <span className={`text-app-caption font-medium ${tone}`}>{title}</span>
            <span className="dash-figure text-muted-foreground text-app-caption">{count}</span>
            <span className="ms-auto flex items-center gap-3">
                {income !== undefined && income > 0 ? (
                    <span className="dash-figure text-app-income text-app-caption">{cash.signed(income, true)}</span>
                ) : null}
                {spend !== undefined && spend > 0 ? (
                    <span className="dash-figure text-app-spend text-app-caption">{cash.signed(spend, false)}</span>
                ) : null}
            </span>
        </div>
    );
}

export { upcomingView, UpcomingTimeline } from "./agenda";
