import { useLayoutMirror } from "@outlayr/shared/lifecycle";
import { useRef, useState } from "react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { fadeIn, shownOf } from "./fade";

type SwapKey = string | number | boolean;

interface Layer {
    id: number;
    key: SwapKey;
    node: ReactNode;
}

/** Exact and free of any scale around it: offsetWidth rounds down, which is enough to wrap the label. */
const widthOf = (node: HTMLElement) => Number.parseFloat(getComputedStyle(node).width);

/** A button is as wide as its label, so without this its edge and the controls beside it would jump. */
function easeWidth(label: HTMLElement, old: HTMLElement) {
    if (!label.closest("button")) {
        return;
    }
    const running = label.getAnimations();
    const from = widthOf(running.length > 0 ? label : old);
    for (const each of running) {
        each.cancel();
    }
    const to = widthOf(label);
    const style = getComputedStyle(label);
    const duration = Number.parseFloat(style.getPropertyValue("--duration-app-dissolve"));
    if (from === to || !(duration > 0) || matchMedia("(prefers-reduced-motion: reduce)").matches) {
        return;
    }
    label.animate([{ width: `${from}px` }, { width: `${to}px` }], {
        duration,
        easing: style.getPropertyValue("--ease-app-dissolve").trim() || "ease-out",
    });
    // The new words keep their final lines, or a longer label wraps until the width has caught up.
    label.lastElementChild?.animate({ minWidth: [`${to}px`, `${to}px`] }, duration);
}

/**
 * A label that crossfades when `swapKey` changes ("Send" to "Sending…", a plan's price), instead of cutting at once.
 * Change `swapKey` whenever the text changes; the first render never animates.
 */
export function SwapText({
    children,
    className,
    swapKey,
}: {
    children: ReactNode;
    className?: string;
    swapKey: SwapKey;
}) {
    const [shown, setShown] = useState<Layer>({ id: 0, key: swapKey, node: children });
    const [leaving, setLeaving] = useState<readonly Layer[]>([]);
    if (shown.key !== swapKey) {
        setLeaving([...leaving, shown]);
        setShown({ id: shown.id + 1, key: swapKey, node: children });
    } else if (shown.node !== children) {
        // Keep the snapshot current, so a swap fades out what was last on screen, not what the key first showed.
        setShown({ ...shown, node: children });
    }
    const root = useRef<HTMLSpanElement>(null);
    const last = useRef<HTMLElement>(null);
    useLayoutMirror([swapKey], () => {
        const now = root.current?.lastElementChild;
        const old = now?.previousElementSibling;
        if (root.current && now instanceof HTMLElement) {
            if (last.current && old instanceof HTMLElement) {
                old.style.opacity = String(shownOf(last.current));
                fadeIn(now);
                easeWidth(root.current, old);
            }
            last.current = now;
        }
        return undefined;
    });
    return (
        <span className={cn("relative inline-grid min-w-0 items-center", className)} ref={root}>
            {leaving.map(({ id, node }) => (
                <span
                    aria-hidden
                    className="app-swap-out col-start-1 row-start-1 min-w-0 in-[button]:absolute in-[button]:whitespace-nowrap"
                    inert
                    key={`out-${id}`}
                    onAnimationEnd={() => setLeaving((layers) => layers.filter((layer) => layer.id !== id))}
                >
                    {node}
                </span>
            ))}
            <span className="col-start-1 row-start-1 min-w-0" key={`in-${shown.id}`}>
                {children}
            </span>
        </span>
    );
}
