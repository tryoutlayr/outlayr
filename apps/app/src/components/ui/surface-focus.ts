import { useRef, useState } from "react";
import type { FocusEvent } from "react";

/** What opened the surface that just went away, for one that takes its place in the same commit. */
let handover: HTMLElement | null = null;

interface Choice<Initial, Final> {
    /** Where focus starts when the caller leaves it open. The kit's own choice without it. */
    fallback?: Initial;
    finalFocus: Final | undefined;
    initialFocus: Initial | undefined;
}

/**
 * React's `autoFocus` leaves no attribute, and a kit dialog opened from code would move that focus to its first
 * control. So once focus has landed in a surface the kit is told to leave it. And a dialog that replaces another
 * mounts with focus on the body, so it returns focus to the opener of the one it replaced.
 */
export function useSurfaceFocus<Initial, Final>({ fallback, finalFocus, initialFocus }: Choice<Initial, Final>) {
    const [surface, setSurface] = useState<HTMLElement | null>(null);
    // The surface it landed in, so one that opens later starts over.
    const [taken, setTaken] = useState<HTMLElement | null>(null);
    const opener = useRef<HTMLElement | null>(null);
    const inherited = useRef<HTMLElement | null>(null);
    return {
        part: {
            // Null falls through to the element the kit remembers.
            finalFocus: finalFocus ?? (() => inherited.current),
            initialFocus: initialFocus ?? (surface !== null && taken === surface ? ("none" as const) : fallback),
        },
        /** For the element the part renders: the kit merges these with the part's own ref and handlers. */
        surface: {
            onFocusCapture: (event: FocusEvent<HTMLElement>) => {
                const from = event.relatedTarget;
                if (event.currentTarget.contains(from)) {
                    return;
                }
                setTaken(event.currentTarget);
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
                    });
                };
            },
        },
    };
}
