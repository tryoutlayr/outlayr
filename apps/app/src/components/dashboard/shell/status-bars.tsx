import { useLayoutMirror } from "@outlayr/shared/lifecycle";
import { createContext, useContext, useSyncExternalStore } from "react";
import type { ReactNode } from "react";

export const StatusBarsNode = createContext<ReactNode>(null);

// Pages that draw the bar under their own page bar. A group-has() rule used to hide the shell's copy, but any
// group-has rule makes Chrome restyle the whole page on every DOM change.
let pageBars = 0;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};
const pageBarCount = () => pageBars;
const noPageBars = () => 0;
const countPageBars = (change: number) => {
    pageBars += change;
    for (const listener of listeners) {
        listener();
    }
};

/** Draws the provider's bar where the page header or the phone shell leaves room for it. */
const PLACEMENT = {
    bare: undefined,
    page: "max-lg:hidden",
    shell: undefined,
} as const;

export function StatusBars({ placement = "page" }: { placement?: keyof typeof PLACEMENT }) {
    const bars = useContext(StatusBarsNode);
    const shownByPage = useSyncExternalStore(subscribe, pageBarCount, noPageBars) > 0;
    // A skeleton draws no bar, so the shell keeps its own while one is up.
    const counts = placement === "page" && bars !== null;
    // A layout effect, so the shell's copy goes in the same frame the page's arrives.
    useLayoutMirror([counts], () => {
        if (!counts) {
            return undefined;
        }
        countPageBars(1);
        return () => countPageBars(-1);
    });
    if (bars === null) {
        return null;
    }
    // Desktop pages without a page bar (pending, first visit) keep the shell's bar.
    const className = placement === "shell" && shownByPage ? "lg:hidden" : PLACEMENT[placement];
    return <div className={className}>{bars}</div>;
}
