import { useRef, useState } from "react";
import type { FocusEvent, ReactNode } from "react";

import type { Styled } from "@/lib/utils";

/** What opened the surface that just went away, for one that takes its place in the same commit. */
let handover: HTMLElement | null = null;

/** What had focus last, newest first. A dialog can outlive its opener: "Discard" removes the form that asked. */
let trail: HTMLElement[] = [];

if (typeof document !== "undefined") {
    document.addEventListener("focusin", ({ target }) => {
        if (target instanceof HTMLElement) {
            trail = [target, ...trail.filter((each) => each !== target && each.isConnected)].slice(0, 8);
        }
    });
}

const canHold = (each: HTMLElement) =>
    each.isConnected && each.getClientRects().length > 0 && !each.closest("[data-closed], [inert]");

/** A list that takes focus only from code hands it to its first control, as the kit would stop on the list itself. */
function landing(target: HTMLElement | null | undefined) {
    if (!target || target.tabIndex >= 0) {
        return target;
    }
    const controls = target.querySelectorAll<HTMLElement>(":enabled, a[href], [tabindex]");
    return [...controls].find((each) => each.tabIndex >= 0 && canHold(each)) ?? target;
}

/** For a surface whose opener left the page with it. The kit has looked near the opener by then, and found nothing. */
function recover() {
    if (document.activeElement !== document.body) {
        return;
    }
    // A text field would bring the keyboard up on a phone.
    const touch = matchMedia("(pointer: coarse)").matches;
    trail.find((each) => canHold(each) && !(touch && each.matches("input, textarea, [contenteditable]")))?.focus();
}

/** Where focus goes on close. Null leaves it to the kit, which remembers the opener. */
type FinalFocus = () => HTMLElement | null | undefined;

/** The props of a kit part that holds a whole dialog, sheet or drawer, as our wrappers take them. */
export type SurfaceProps<Props> = Omit<Styled<Props>, "children" | "finalFocus"> & {
    children?: ReactNode;
    finalFocus?: FinalFocus;
};

interface Choice<Initial> {
    /** Where focus starts when the caller leaves it open. The kit's own choice without it. */
    fallback?: Initial;
    finalFocus: FinalFocus | undefined;
    initialFocus: Initial | undefined;
}

/**
 * React's `autoFocus` leaves no attribute, and a kit dialog opened from code would move that focus to its first
 * control. So once focus has landed in a surface the kit is told to leave it. And a dialog that replaces another
 * mounts with focus on the body, so it returns focus to the opener of the one it replaced.
 */
export function useSurfaceFocus<Initial>({ fallback, finalFocus, initialFocus }: Choice<Initial>) {
    const [surface, setSurface] = useState<HTMLElement | null>(null);
    // Where focus first landed, and in which surface, so one that mounts later starts over.
    const [first, setFirst] = useState<{ surface: HTMLElement; target: HTMLElement } | null>(null);
    const [inside, setInside] = useState(false);
    const opener = useRef<HTMLElement | null>(null);
    const inherited = useRef<HTMLElement | null>(null);
    // One that reopens while it still fades out mounts nothing, so `autoFocus` cannot run again.
    const again = inside ? ("none" as const) : () => first?.target;
    return {
        part: {
            // Null falls through to the element the kit remembers.
            finalFocus: () => (finalFocus ? landing(finalFocus()) : inherited.current),
            initialFocus: initialFocus ?? (first !== null && first.surface === surface ? again : fallback),
        },
        /** For the element the part renders: the kit merges these with the part's own ref and handlers. */
        surface: {
            onBlurCapture: (event: FocusEvent<HTMLElement>) => {
                if (!event.currentTarget.contains(event.relatedTarget)) {
                    setInside(false);
                }
            },
            onFocusCapture: (event: FocusEvent<HTMLElement>) => {
                const from = event.relatedTarget;
                if (event.currentTarget.contains(from)) {
                    return;
                }
                const next = { surface: event.currentTarget, target: event.target };
                setFirst((current) => (current?.surface === next.surface ? current : next));
                setInside(true);
                opener.current ??= from instanceof HTMLElement ? from : null;
            },
            ref: (element: HTMLElement | null) => {
                if (!element) {
                    return;
                }
                setSurface(element);
                const active = document.activeElement;
                inherited.current = active === document.body || element.contains(active) ? handover : null;
                return () => {
                    setSurface(null);
                    const left = inherited.current ?? opener.current;
                    opener.current = null;
                    handover = left;
                    // The surface that takes over attaches in this same commit.
                    queueMicrotask(() => {
                        if (handover === left) {
                            handover = null;
                        }
                        if (left?.isConnected === false) {
                            queueMicrotask(recover);
                        }
                    });
                };
            },
        },
    };
}
