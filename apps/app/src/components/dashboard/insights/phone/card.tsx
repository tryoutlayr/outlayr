import type { ReactNode } from "react";

import { FIGURE } from "../parts";

export const MONO = `${FIGURE} text-app-label`;

interface PhoneCardProps {
    aside?: ReactNode;
    children: ReactNode;
    className?: string;
    title: ReactNode;
}

/** A compact panel: the title row and a flat surface under it. */
export function PhoneCard({ aside, children, className = "", title }: PhoneCardProps) {
    return (
        <section className={`app-rise-in app-panel min-w-0 ${className}`}>
            <div className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 px-4 pt-3 pb-1">
                <h2 className="text-app-title min-w-0 font-semibold [overflow-wrap:anywhere]">{title}</h2>
                {aside ? <div className="text-app-label ml-auto shrink-0 whitespace-nowrap">{aside}</div> : null}
            </div>
            <div className="min-w-0">{children}</div>
        </section>
    );
}

/** The figure at the right of a card's title, with the word that names it. */
export function Aside({ label, value }: { label?: string; value: string }) {
    return (
        <>
            {label ? <span className="me-1">{label}</span> : null}
            <b className={`${MONO} text-foreground font-medium`}>{value}</b>
        </>
    );
}

export function Nothing({ children }: { children: ReactNode }) {
    return <p className="text-muted-foreground text-app-body px-4 py-3.5">{children}</p>;
}

/** The frame's 8px key, smaller than the tabs' swatch. */
export function Key({ color }: { color: string }) {
    return <span aria-hidden className="size-2 shrink-0 rounded-xs" style={{ background: color }} />;
}
