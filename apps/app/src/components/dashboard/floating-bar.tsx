import { useLayoutMirror } from "@outlayr/shared/lifecycle";
import { useRef, useState } from "react";
import type { ReactNode } from "react";

import { GlassSurface } from "@/components/ui/glass";
import { repaintGlass } from "@/lib/glass/load";
import { createSpring } from "@/lib/spring";
import { cn } from "@/lib/utils";

/** The edge that stays put while the bar grows. */
type Anchor = "center" | "end";

interface FloatingBarProps {
    anchor?: Anchor;
    /** One element. Its direct children travel with the glass, and an SVG has no layout offsets, so wrap it. */
    children: ReactNode;
    className: string;
    open: boolean;
    surfaceClassName?: string;
}

interface Place {
    x: number;
    y: number;
}

/** Layout moves an item at once. This holds it where it was and lets it glide over with the glass. */
function follow(item: HTMLElement, start: Place) {
    let rest: Readonly<Place> = start;
    let current: Readonly<Place> = start;
    const place = () => {
        const x = current.x - rest.x;
        const y = current.y - rest.y;
        item.style.translate = x === 0 && y === 0 ? "" : `${x}px ${y}px`;
    };
    const motion = createSpring({ ...start }, "glide", (frame) => {
        current = frame;
        place();
    });
    return {
        to(next: Place) {
            rest = next;
            // The spring first writes on the next frame, and this one must not show the new layout.
            place();
            motion.to(next);
        },
        stop() {
            motion.stop();
            item.style.translate = "";
        },
    };
}

function rise(node: HTMLDivElement, surface: HTMLDivElement, anchor: Anchor, onExit: () => void) {
    const glass = surface.querySelector<HTMLElement>("[data-glass]");
    const size = () => ({ width: node.offsetWidth, height: node.offsetHeight });
    const hidden = { ...size(), lift: 0 };
    let exiting = false;
    const motion = createSpring(hidden, "glide", ({ width, height, lift }) => {
        node.style.translate = `0 ${(1 - lift) * (height + 20)}px`;
        node.style.opacity = String(lift);
        surface.style.width = `${width}px`;
        surface.style.height = `${height}px`;
        if (glass) {
            repaintGlass(glass);
        }
        if (exiting && lift === 0) {
            onExit();
        }
    });
    motion.jump(hidden);
    const items = new Map<HTMLElement, ReturnType<typeof follow>>();
    // Measured from the edge that stays put, so an item and the glass edge beside it cover the same distance.
    const placeOf = (item: HTMLElement): Place => ({
        x:
            anchor === "end"
                ? item.offsetLeft + item.offsetWidth - node.offsetWidth
                : item.offsetLeft - node.offsetWidth / 2,
        y: item.offsetTop - node.offsetHeight,
    });
    const target = () => {
        motion.to({ ...size(), lift: exiting ? 0 : 1 });
        for (const [item, follower] of items) {
            if (!node.contains(item)) {
                follower.stop();
                items.delete(item);
            }
        }
        for (const item of surface.nextElementSibling?.children ?? []) {
            if (item instanceof HTMLElement) {
                const place = placeOf(item);
                const follower = items.get(item);
                if (follower) {
                    follower.to(place);
                } else {
                    items.set(item, follow(item, place));
                }
            }
        }
    };
    const observer = new ResizeObserver(target);
    observer.observe(node);
    return {
        show(open: boolean) {
            exiting = !open;
            target();
        },
        stop() {
            observer.disconnect();
            motion.stop();
            for (const follower of items.values()) {
                follower.stop();
            }
        },
    };
}

/** Text that changes in place: it always takes the room of the widest value it can show. */
export function Steady({ children, className, widest }: { children: ReactNode; className?: string; widest: string }) {
    return (
        <span
            className={cn(
                "block truncate tabular-nums after:invisible after:block after:h-0 after:content-[attr(data-widest)]",
                className
            )}
            data-widest={widest}
        >
            {children}
        </span>
    );
}

/** A glass bar that rises over the content, resizes with what it holds and leaves the same way. */
export function FloatingBar({ anchor = "center", children, className, open, surfaceClassName }: FloatingBarProps) {
    const node = useRef<HTMLDivElement>(null);
    const surface = useRef<HTMLDivElement>(null);
    const motion = useRef<ReturnType<typeof rise> | null>(null);
    // Keep the last contents through exit. Opening again midway reverses the same spring.
    const [content, setContent] = useState<ReactNode>(null);
    if (open && children !== content) {
        setContent(children);
    }
    const present = content !== null;
    useLayoutMirror([anchor, present], () => {
        if (!node.current || !surface.current) {
            return undefined;
        }
        const bar = rise(node.current, surface.current, anchor, () => setContent(null));
        motion.current = bar;
        return () => {
            bar.stop();
            motion.current = null;
        };
    });
    useLayoutMirror([open, present], () => {
        motion.current?.show(open);
        return undefined;
    });
    if (!present) {
        return null;
    }
    return (
        <div className={className} inert={!open}>
            <div className="pointer-events-auto relative isolate max-w-full" ref={node}>
                <GlassSurface
                    className={cn(
                        "absolute bottom-0 -z-1 size-full rounded-full",
                        anchor === "end" ? "end-0" : "left-1/2 -translate-x-1/2",
                        surfaceClassName
                    )}
                    ref={surface}
                />
                {content}
            </div>
        </div>
    );
}

interface SelectionDockProps extends Omit<FloatingBarProps, "className"> {
    className?: string;
    spacerClassName?: string;
}

/**
 * The bar for checked rows. The spacer lets the last row scroll clear of it, and closes gradually because
 * dropping it at once would snap a list that is scrolled to its end.
 */
export function SelectionDock({ className, open, spacerClassName, ...bar }: SelectionDockProps) {
    return (
        <>
            <div
                aria-hidden
                className={cn(
                    "h-0 shrink-0 transition-[height] duration-(--duration-app-dissolve) ease-(--ease-app-dissolve) motion-reduce:transition-none",
                    open && "h-20",
                    spacerClassName
                )}
                data-selection-open={open || undefined}
            />
            <FloatingBar
                {...bar}
                className={cn(
                    "pointer-events-none sticky bottom-[calc(var(--app-bottom-bar,env(safe-area-inset-bottom))+1.25rem)] z-30 flex h-0 shrink-0 items-end justify-center",
                    className
                )}
                open={open}
            />
        </>
    );
}
