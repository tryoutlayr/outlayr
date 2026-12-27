import { useLayoutMirror } from "@outlayr/shared/lifecycle";
import { useRef, useState } from "react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

type SwapKey = string | number | boolean;

interface Layer {
    key: SwapKey;
    node: ReactNode;
}

/** A button is as wide as its label, so without this its edge and the controls beside it would jump. */
function easeWidth(label: HTMLElement) {
    const old = label.querySelector<HTMLElement>(":scope > [inert]");
    if (!old || !label.closest("button")) {
        return;
    }
    const running = label.getAnimations();
    const from = running.length > 0 ? label.offsetWidth : old.offsetWidth;
    for (const each of running) {
        each.cancel();
    }
    const to = label.offsetWidth;
    const style = getComputedStyle(label);
    const duration = Number.parseFloat(style.getPropertyValue("--duration-app-dissolve"));
    if (from === to || !(duration > 0) || matchMedia("(prefers-reduced-motion: reduce)").matches) {
        return;
    }
    label.animate([{ width: `${from}px` }, { width: `${to}px` }], {
        duration,
        easing: style.getPropertyValue("--ease-app-dissolve").trim() || "ease-out",
    });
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
    const [shown, setShown] = useState<Layer>({ key: swapKey, node: children });
    const [leaving, setLeaving] = useState<Layer | null>(null);
    if (shown.key !== swapKey) {
        setLeaving(shown);
        setShown({ key: swapKey, node: children });
    } else if (shown.node !== children) {
        // Keep the snapshot current, so a swap fades out what was last on screen, not what the key first showed.
        setShown({ key: swapKey, node: children });
    }
    const root = useRef<HTMLSpanElement>(null);
    useLayoutMirror([swapKey], () => {
        if (root.current) {
            easeWidth(root.current);
        }
        return undefined;
    });
    return (
        <span className={cn("relative inline-grid min-w-0 items-center", className)} ref={root}>
            {leaving === null ? null : (
                <span
                    aria-hidden
                    className="app-swap-out col-start-1 row-start-1 min-w-0 in-[button]:absolute in-[button]:whitespace-nowrap"
                    inert
                    key={`out-${String(leaving.key)}`}
                    onAnimationEnd={() => setLeaving(null)}
                >
                    {leaving.node}
                </span>
            )}
            <span
                className={cn("col-start-1 row-start-1 min-w-0", leaving !== null && "app-swap-in")}
                key={`in-${String(swapKey)}`}
            >
                {children}
            </span>
        </span>
    );
}
