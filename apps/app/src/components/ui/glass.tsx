import { Tabs } from "@base-ui/react/tabs";
import { useLayoutMirror, useOnUnmount } from "@outlayr/shared/lifecycle";
import { useRef, useState } from "react";
import type { ComponentProps, CSSProperties, RefObject } from "react";

import { observeGlass, repaintGlass } from "@/lib/glass/load";
import { createSpring } from "@/lib/spring";
import { cn } from "@/lib/utils";

import "./glass.css";

interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
}

function position(element: HTMLElement, box: Box, speed = 0) {
    element.style.translate = `${box.x}px ${box.y}px`;
    element.style.width = `${box.width}px`;
    element.style.height = `${box.height}px`;
    repaintGlass(element, speed);
}

function travel(element: HTMLElement, box: Box, zoom: boolean) {
    element.style.display = "";
    position(element, box);
    return createSpring(box, zoom ? "track" : "settle", (frame, speed) => position(element, frame, speed));
}

export interface GlassMotion {
    to: (box: Box) => void;
    jump: (box: Box) => void;
}

interface LensProps extends Box {
    motionRef?: RefObject<GlassMotion | null>;
    animated?: boolean;
    ref?: RefObject<HTMLSpanElement | null>;
    revision?: string | number;
    className?: string;
    kind?: "selection" | "zoom";
}

function Lens({
    x,
    y,
    width,
    height,
    animated = true,
    kind = "zoom",
    className,
    style,
    ref,
    revision,
    motionRef,
}: LensProps & { style?: CSSProperties }) {
    const own = useRef<HTMLSpanElement>(null);
    const element = ref ?? own;
    const spring = useRef<ReturnType<typeof travel> | null>(null);
    function move(next: Box, animate: boolean) {
        const node = element.current;
        if (!node) {
            return;
        }
        if (!next.width || !next.height) {
            // An unmeasured lens keeps its CSS box. One that collapses goes at once and reappears in place.
            if (spring.current) {
                spring.current.stop();
                spring.current = null;
                node.style.display = "none";
                // The canvas still holds its last frame, and the next draw marks it ready again. The read commits
                // the hidden state, or a lens that returns in the same task would fade out from that frame.
                delete node.dataset.glassReady;
                node.getBoundingClientRect();
            }
            return;
        }
        if (!spring.current) {
            spring.current = travel(node, next, kind === "zoom");
        } else if (animate) {
            spring.current.to(next);
        } else {
            spring.current.jump(next);
        }
    }
    useLayoutMirror([x, y, width, height, animated, kind], () => {
        move({ x, y, width, height }, animated);
    });
    useLayoutMirror([motionRef, animated, kind], () => {
        if (!motionRef) {
            return;
        }
        motionRef.current = {
            to: (next) => move(next, animated),
            jump: (next) => move(next, false),
        };
        return () => {
            motionRef.current = null;
        };
    });
    useOnUnmount(() => spring.current?.stop());
    useLayoutMirror([revision], () => {
        if (element.current) {
            repaintGlass(element.current);
        }
    });
    useLayoutMirror([animated], () => {
        if (animated && element.current) {
            return observeGlass(element.current);
        }
    });
    return (
        <span
            aria-hidden="true"
            className={cn(kind === "zoom" ? "rounded-full" : "rounded-app-sm", className)}
            data-glass={kind}
            data-glass-revision={revision}
            data-glass-skip=""
            ref={element}
            style={style}
        >
            <canvas />
        </span>
    );
}

export function GlassLens(props: LensProps & { animated: boolean }) {
    // React owns only the server position. Later geometry belongs to the spring, including between two frames.
    const [initial] = useState({ width: props.width, height: props.height, translate: `${props.x}px ${props.y}px` });
    return <Lens {...props} style={initial} />;
}

export function GlassTabLens({ className }: { className?: string }) {
    return (
        <Tabs.Indicator
            data-slot="tabs-indicator"
            className="pointer-events-none absolute inset-0"
            renderBeforeHydration
            render={(props, { activeTabPosition, activeTabSize }) => (
                <span {...props} data-glass-skip="">
                    <Lens
                        className={className}
                        kind="selection"
                        x={activeTabPosition?.left ?? 0}
                        y={activeTabPosition?.top ?? 0}
                        width={activeTabSize?.width ?? 0}
                        height={activeTabSize?.height ?? 0}
                    />
                </span>
            )}
        />
    );
}

export function GlassBackdrop() {
    return (
        <span aria-hidden="true" data-glass="surface" data-glass-skip="" ref={observeGlass}>
            <canvas />
        </span>
    );
}

export function GlassSurface({ className, children, ...props }: ComponentProps<"div">) {
    return (
        <div className={cn("rounded-app-xl relative isolate", className)} {...props}>
            <GlassBackdrop />
            {children}
        </div>
    );
}
