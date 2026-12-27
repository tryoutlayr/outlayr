import { useLayoutMirror } from "@outlayr/shared/lifecycle";
import { useRef, useState } from "react";
import type { ReactNode } from "react";

import { GlassSurface } from "@/components/ui/glass";
import { repaintGlass } from "@/lib/glass/load";
import { createSpring } from "@/lib/spring";
import { cn } from "@/lib/utils";

interface FloatingBarProps {
    children: ReactNode;
    className: string;
    open: boolean;
    surfaceClassName?: string;
}

function rise(node: HTMLDivElement, surface: HTMLDivElement, onExit: () => void) {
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
    const target = () => motion.to({ ...size(), lift: exiting ? 0 : 1 });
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
        },
    };
}

/** A glass bar that rises over the content, resizes with what it holds and leaves the same way. */
export function FloatingBar({ children, className, open, surfaceClassName }: FloatingBarProps) {
    const node = useRef<HTMLDivElement>(null);
    const surface = useRef<HTMLDivElement>(null);
    const motion = useRef<ReturnType<typeof rise> | null>(null);
    // Keep the last contents through exit. Opening again midway reverses the same spring.
    const [content, setContent] = useState<ReactNode>(null);
    if (open && children !== content) {
        setContent(children);
    }
    const present = content !== null;
    useLayoutMirror([present], () => {
        if (!node.current || !surface.current) {
            return undefined;
        }
        const bar = rise(node.current, surface.current, () => setContent(null));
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
                        "absolute bottom-0 left-1/2 -z-1 size-full -translate-x-1/2 rounded-full",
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
