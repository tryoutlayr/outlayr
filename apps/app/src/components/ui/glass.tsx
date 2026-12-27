import { Tabs } from "@base-ui/react/tabs";
import { useLayoutMirror, useOnUnmount } from "@outlayr/shared/lifecycle";
import { useRef, useState } from "react";
import type { ComponentProps, CSSProperties } from "react";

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

function position(element: HTMLElement, box: Box) {
    element.style.translate = `${box.x}px ${box.y}px`;
    element.style.width = `${box.width}px`;
    element.style.height = `${box.height}px`;
    repaintGlass(element);
}

function travel(element: HTMLElement, box: Box, zoom: boolean) {
    position(element, box);
    return createSpring(box, zoom ? "track" : "settle", (frame) => position(element, frame));
}

interface LensProps extends Box {
    animated?: boolean;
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
}: LensProps & { style?: CSSProperties }) {
    const element = useRef<HTMLSpanElement>(null);
    const spring = useRef<ReturnType<typeof travel> | null>(null);
    useLayoutMirror([x, y, width, height, animated, kind], () => {
        const node = element.current;
        if (!node || !width || !height) {
            return;
        }
        const next = { x, y, width, height };
        if (!spring.current) {
            spring.current = travel(node, next, kind === "zoom");
        } else if (animated) {
            spring.current.to(next);
        } else {
            spring.current.jump(next);
        }
    });
    useOnUnmount(() => spring.current?.stop());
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
            className="pointer-events-none absolute inset-0 -z-1"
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
