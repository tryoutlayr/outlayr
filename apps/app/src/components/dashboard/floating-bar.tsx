import { useLayoutMirror } from "@outlayr/shared/lifecycle";
import { useRef, useState } from "react";
import type { ReactNode } from "react";

import { GlassSurface } from "@/components/ui/glass";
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
}

/** Layout moves an item at once. This holds it where it was and lets it glide over with the glass. */
function follow(item: HTMLElement, start: number) {
    let rest = start;
    let current = start;
    const place = () => {
        item.style.translate = current === rest ? "" : `${current - rest}px`;
    };
    const motion = createSpring({ x: start }, "glide", ({ x }) => {
        current = x;
        place();
    });
    const land = (next: number) => {
        rest = next;
        motion.jump({ x: next });
    };
    return {
        land,
        to(next: number) {
            rest = next;
            // The spring first writes on the next frame, and this one must not show the new layout.
            place();
            motion.to({ x: next });
        },
        stop: () => land(rest),
    };
}

/** A toast at rest ends below this, phone tabs included. */
const TOAST_REACH = 160;

let toastSheet: CSSStyleSheet | undefined;
let raised: number | undefined;

/**
 * Toasts rest above this height, see `ui/toast.css`. It has a sheet of its own because a variable on the root
 * restyles the whole page, 40ms just as the bar starts to move.
 */
function raiseToasts(top: number) {
    if (top === raised) {
        return;
    }
    raised = top;
    if (!toastSheet) {
        toastSheet = new CSSStyleSheet();
        document.adoptedStyleSheets.push(toastSheet);
    }
    toastSheet.replaceSync(`[data-slot="toast-region"]{--selection-bar:${top}px}`);
}

function rise(node: HTMLDivElement, surface: HTMLDivElement, anchor: Anchor, onExit: () => void) {
    let exiting = false;
    let height = node.offsetHeight;
    const lift = createSpring({ at: 0 }, "glide", ({ at }) => {
        node.style.translate = `0 ${(1 - at) * (height + 20)}px`;
        // Not on their parent: inside one that is fading, the glass would see no page to blur.
        for (const part of [surface, surface.nextElementSibling]) {
            if (part instanceof HTMLElement) {
                part.style.opacity = String(at);
            }
        }
        if (exiting && at === 0) {
            onExit();
        }
    });
    lift.jump({ at: 0 });
    const stretch = createSpring({ width: node.offsetWidth }, "glide", ({ width }) => {
        surface.style.width = `${width}px`;
    });
    const items = new Map<HTMLElement, ReturnType<typeof follow>>();
    // The pill's own wrapper is as wide as the pill, so only the window can squeeze it.
    const roomOf = () => (anchor === "end" ? window.innerWidth : (node.parentElement?.offsetWidth ?? 0));
    let room = 0;
    // Two bars are out of the toasts' way: the one in the corner, and the one a short import review leaves mid-page.
    const clearToasts = () => {
        if (anchor === "center" && node.parentElement) {
            const floor = document.documentElement.clientHeight - node.parentElement.getBoundingClientRect().bottom;
            raiseToasts(exiting || floor > TOAST_REACH ? 0 : floor + height);
        }
    };
    const fit = () => {
        // A resized window or a folded sidebar can rewrap or relabel the items, so nothing holds its old place.
        const resized = room !== roomOf();
        room = roomOf();
        height = node.offsetHeight;
        clearToasts();
        const width = node.offsetWidth;
        const origin = anchor === "end" ? width : width / 2;
        const children = [...(surface.nextElementSibling?.children ?? [])].filter(
            (item) => item instanceof HTMLElement
        );
        // The last item is held by its end, so one that grows cannot reach past the glass.
        const places = children.map(
            (item, index) => item.offsetLeft + (index === children.length - 1 ? item.offsetWidth : 0) - origin
        );
        const move = resized ? "jump" : "to";
        stretch[move]({ width });
        for (const [item, follower] of items) {
            if (!children.includes(item)) {
                follower.stop();
                items.delete(item);
            }
        }
        for (const [index, item] of children.entries()) {
            const x = places[index] ?? 0;
            const follower = items.get(item);
            if (follower) {
                follower[resized ? "land" : "to"](x);
            } else {
                items.set(item, follow(item, x));
            }
        }
    };
    const observer = new ResizeObserver(fit);
    observer.observe(node);
    const dock = node.parentElement;
    if (dock) {
        observer.observe(dock);
    }
    // The bar rests elsewhere while a phone's keyboard is up, and on the iPhone it takes a moment to come back.
    // `keyboard-inset.ts` moves it on these same events, so it is measured after them.
    let frame = 0;
    const measure = () => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(clearToasts);
    };
    const settle = ({ target }: TransitionEvent) => {
        if (target === dock) {
            clearToasts();
        }
    };
    window.visualViewport?.addEventListener("resize", measure);
    window.visualViewport?.addEventListener("scroll", measure);
    dock?.addEventListener("transitionend", settle);
    fit();
    return {
        show(open: boolean) {
            exiting = !open;
            clearToasts();
            lift.to({ at: open ? 1 : 0 });
        },
        stop() {
            exiting = true;
            clearToasts();
            observer.disconnect();
            cancelAnimationFrame(frame);
            window.visualViewport?.removeEventListener("resize", measure);
            window.visualViewport?.removeEventListener("scroll", measure);
            dock?.removeEventListener("transitionend", settle);
            lift.stop();
            stretch.stop();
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
export function FloatingBar({ anchor = "center", children, className, open }: FloatingBarProps) {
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
                        "absolute bottom-0 -z-1 size-full",
                        anchor === "end" ? "end-0" : "left-1/2 -translate-x-1/2"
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
                    "pointer-events-none sticky bottom-[calc(var(--app-dock-floor)+1.25rem)] z-30 flex h-0 shrink-0 items-end justify-center",
                    // Up with the iPhone's keyboard, and down with it.
                    "motion-safe:supports-[-webkit-touch-callout:none]:transition-[bottom] motion-safe:supports-[-webkit-touch-callout:none]:duration-250 motion-safe:supports-[-webkit-touch-callout:none]:ease-[cubic-bezier(0.38,0.7,0.125,1)]",
                    className
                )}
                open={open}
            />
        </>
    );
}
