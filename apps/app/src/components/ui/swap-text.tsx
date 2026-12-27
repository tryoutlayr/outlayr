import { useLayoutMirror } from "@outlayr/shared/lifecycle";
import { useRef, useState } from "react";
import type { ReactNode } from "react";

import { NEARLY_GONE, dissolve, opacityOf } from "@/lib/dissolve";
import { cn } from "@/lib/utils";

type SwapKey = string | number | boolean;

interface Layer {
    id: number;
    key: SwapKey;
    node: ReactNode;
}

interface Swap {
    count: number;
    layers: readonly Layer[];
    shown: number;
}

/** Exact and free of any scale around it: offsetWidth rounds down, which is enough to wrap the label. */
const widthOf = (node: HTMLElement) => Number.parseFloat(getComputedStyle(node).width);

/** A button is as wide as its label, so without this its edge and the controls beside it would jump. */
function easeWidth(label: HTMLElement, now: HTMLElement, old: HTMLElement) {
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
    now.animate({ minWidth: [`${to}px`, `${to}px`] }, duration);
}

/**
 * A label that dissolves into the next when `swapKey` changes ("Send" to "Sending…"), instead of cutting at once.
 * Change `swapKey` whenever the text changes; the first render never animates. A lone amount uses `ChangingAmount`.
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
    const [{ count, layers, shown }, setState] = useState<Swap>({
        count: 1,
        layers: [{ id: 0, key: swapKey, node: children }],
        shown: 0,
    });
    const current = layers.find(({ id }) => id === shown);
    if (current?.key !== swapKey) {
        // A label that comes back while it is still leaving turns around where it is.
        const back = layers.find(({ key }) => key === swapKey);
        setState({
            count: count + 1,
            layers: back ? layers : [...layers, { id: count, key: swapKey, node: children }],
            shown: back?.id ?? count,
        });
    } else if (current.node !== children) {
        // Keep the snapshot current, so a swap fades out what was last on screen, not what the key first showed.
        setState({
            count,
            layers: layers.map((layer) => (layer.id === shown ? { ...layer, node: children } : layer)),
            shown,
        });
    }
    const root = useRef<HTMLSpanElement>(null);
    const last = useRef<HTMLElement>(null);
    useLayoutMirror([shown], () => {
        const label = root.current;
        const nodes = [...(label?.children ?? [])].filter((node) => node instanceof HTMLElement);
        const now = nodes.find((node) => !node.inert);
        const old = last.current;
        if (label && now && old && old !== now) {
            const others = nodes.filter((node) => node !== now);
            dissolve(now, { delay: NEARLY_GONE * Math.max(0, ...others.map(opacityOf)), from: 0, to: 1 });
            for (const node of others) {
                const id = Number(node.dataset.layer);
                dissolve(node, {
                    onEnd: () =>
                        setState((state) => ({
                            ...state,
                            layers: state.layers.filter((each) => each.id === state.shown || each.id !== id),
                        })),
                    to: 0,
                });
            }
            easeWidth(label, now, old);
        }
        last.current = now ?? null;
        return undefined;
    });
    return (
        <span className={cn("relative inline-grid min-w-0 items-center", className)} ref={root}>
            {layers.map(({ id, node }) => {
                const leaving = id !== shown;
                return (
                    <span
                        aria-hidden={leaving || undefined}
                        className={cn(
                            "col-start-1 row-start-1 min-w-0",
                            leaving && "in-[button]:absolute in-[button]:whitespace-nowrap"
                        )}
                        data-layer={id}
                        inert={leaving}
                        key={id}
                    >
                        {leaving ? node : children}
                    </span>
                );
            })}
        </span>
    );
}
