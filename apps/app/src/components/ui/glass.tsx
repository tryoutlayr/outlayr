import { useLayoutMirror, useOnUnmount } from "@outlayr/shared/lifecycle";
import { TabsIndicator } from "@ui-sdk/react/tabs";
import { useRef, useState } from "react";
import type { ComponentProps, CSSProperties, RefObject } from "react";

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
}

function travel(element: HTMLElement, box: Box, zoom: boolean) {
    element.style.display = "";
    position(element, box);
    return createSpring(box, zoom ? "track" : "settle", (frame) => position(element, frame));
}

export interface GlassMotion {
    to: (box: Box) => void;
    jump: (box: Box) => void;
}

interface LensProps extends Box {
    motionRef?: RefObject<GlassMotion | null>;
    animated?: boolean;
    ref?: RefObject<HTMLSpanElement | null>;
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
    return (
        <span
            aria-hidden="true"
            className={cn(kind === "zoom" ? "rounded-full" : "rounded-app-sm", className)}
            data-glass={kind}
            ref={element}
            style={style}
        />
    );
}

export function GlassLens(props: LensProps & { animated: boolean }) {
    // React owns only the server position. Later geometry belongs to the spring, including between two frames.
    const [initial] = useState({ width: props.width, height: props.height, translate: `${props.x}px ${props.y}px` });
    return <Lens {...props} style={initial} />;
}

const SIDES = ["left", "top", "width", "height"] as const;

/** The kit writes the selected tab's box as CSS variables on its indicator, never as state. The spring reads them. */
function followIndicator(indicator: HTMLElement, lens: RefObject<GlassMotion | null>) {
    const list = indicator.parentElement;
    const side = (name: (typeof SIDES)[number]) =>
        Number.parseFloat(indicator.style.getPropertyValue(`--active-tab-${name}`)) || 0;
    const follow = () => {
        const box = { x: side("left"), y: side("top"), width: side("width"), height: side("height") };
        lens.current?.to(box);
        if (list && box.width && box.height) {
            // From here the selected tab drops the pill it wore for the server, in `GlassTabRest`.
            list.dataset.measured = "";
        }
    };
    const written = new MutationObserver(follow);
    written.observe(indicator, { attributeFilter: ["style"] });
    // The kit skips a hidden list and leaves its old box there. Without it, the pill starts in place on the way back.
    const hidden = new ResizeObserver(() => {
        if (!list?.offsetWidth) {
            for (const name of SIDES) {
                indicator.style.removeProperty(`--active-tab-${name}`);
            }
        }
    });
    if (list) {
        hidden.observe(list);
    }
    follow();
    return () => {
        written.disconnect();
        hidden.disconnect();
    };
}

/** The travelling pill of a tab list. It goes straight inside a positioned, isolated `TabsList` of the kit. */
export function GlassTabLens({ className }: { className?: string }) {
    const lens = useRef<GlassMotion>(null);
    // Kept across renders: React runs a ref's cleanup whenever the function changes.
    const [follow] = useState(
        () => (indicator: HTMLSpanElement | null) => (indicator ? followIndicator(indicator, lens) : undefined)
    );
    return (
        <TabsIndicator className="pointer-events-none absolute inset-0 not-data-visible:hidden" ref={follow}>
            <Lens className={className} kind="selection" motionRef={lens} x={0} y={0} width={0} height={0} />
        </TabsIndicator>
    );
}

/** The server cannot measure, so the selected tab wears this pill, in the lens's classes, until the lens is there. */
export function GlassTabRest({ className }: { className?: string }) {
    return (
        <span aria-hidden="true" data-glass-rest="">
            <span className={cn("rounded-app-sm", className)} data-glass="selection" />
        </span>
    );
}

export function GlassBackdrop() {
    return <span aria-hidden="true" data-glass="surface" />;
}

export function GlassSurface({ className, children, ...props }: ComponentProps<"div">) {
    return (
        <div className={cn("rounded-app-xl relative isolate", className)} {...props}>
            <GlassBackdrop />
            {children}
        </div>
    );
}
