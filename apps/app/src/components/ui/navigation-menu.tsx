"use client";

import {
    NavigationMenuContent as ContentPart,
    NavigationMenu as Root,
    NavigationMenuViewport as ViewportPart,
} from "@ui-sdk/react/navigation-menu";
import type { ComponentProps } from "react";

import { GlassBackdrop } from "@/components/ui/glass";
import { popupEdge } from "@/components/ui/popup-container";
import { POPUP_MOTION } from "@/components/ui/popup-motion";
import { createSpring } from "@/lib/spring";
import { cn } from "@/lib/utils";
import type { Styled } from "@/lib/utils";

import "./navigation-menu.css";

export {
    NavigationMenuItem,
    NavigationMenuLink,
    NavigationMenuList,
    NavigationMenuTrigger,
} from "@ui-sdk/react/navigation-menu";

/** Long enough that a pointer crossing the bar opens nothing, and that a slanted path into the panel keeps it. */
const OPENS_AFTER = 140;
const CLOSES_AFTER = 240;

function NavigationMenu(props: ComponentProps<typeof Root<string>>) {
    return <Root closeDelay={CLOSES_AFTER} delay={OPENS_AFTER} {...props} />;
}

/** New rows start this visible and are whole once the box has a third of its way behind it. */
const SHOWN_AT_START = 0.3;
const SHOWN_AFTER = 1 / 3;

interface Box {
    center: number;
    height: number;
    width: number;
}

const between = (a: Box, b: Box) =>
    Math.abs(a.center - b.center) + Math.abs(a.height - b.height) + Math.abs(a.width - b.width);

const pixels = (value: string) => Number.parseFloat(value) || 0;

/**
 * The kit puts its one viewport under the open trigger at once. The spring draws the way there from wherever the last
 * trip had come to, which a CSS transition would start over at every change of mind.
 */
function followViewport(viewport: HTMLDivElement | null) {
    if (!viewport) {
        return;
    }
    const node = viewport;
    let spring: ReturnType<typeof createSpring<keyof Box>> | undefined;
    let drawn: Box = { center: 0, height: 0, width: 0 };
    let target = drawn;
    let start = drawn;
    let panel: Element | null = null;
    let shown = 1;
    const placed = () => node.offsetLeft + node.offsetWidth / 2;
    function draw() {
        const way = between(start, target);
        if (way) {
            const gone = 1 - between(drawn, target) / way;
            shown = Math.max(shown, Math.min(1, SHOWN_AT_START + (1 - SHOWN_AT_START) * (gone / SHOWN_AFTER)));
        }
        node.style.setProperty("--panel-shown", String(way ? shown : 1));
        node.style.setProperty("--panel-width", `${drawn.width}px`);
        node.style.setProperty("--panel-height", `${drawn.height}px`);
        node.style.translate = `${drawn.center - placed()}px 0`;
    }
    function rest() {
        // Closed for good: the next panel opens in place instead of travelling from this one.
        spring?.stop();
        spring = undefined;
        shown = 1;
        node.style.removeProperty("--panel-shown");
        node.style.removeProperty("--panel-width");
        node.style.removeProperty("--panel-height");
        node.style.removeProperty("translate");
    }
    function follow(jump: boolean) {
        if (!node.offsetWidth) {
            if (spring) {
                rest();
            }
            return;
        }
        const next = {
            center: placed(),
            height: pixels(node.style.getPropertyValue("--viewport-height")),
            width: pixels(node.style.getPropertyValue("--viewport-width")),
        };
        if (!next.width || !next.height) {
            return;
        }
        const current = node.querySelector("[data-nav-panel][data-open]");
        if (current !== panel) {
            panel = current;
            start = drawn;
            shown = spring ? 0 : 1;
        }
        // The kit rounds its place to a pixel at every size on the way, so a pixel off is not a new target.
        const same =
            Math.abs(next.center - target.center) <= 1 && next.width === target.width && next.height === target.height;
        if (!spring) {
            target = next;
            drawn = next;
            spring = createSpring(next, "settle", (frame) => {
                drawn = { ...frame };
                draw();
            });
        } else if (!same) {
            target = next;
            if (jump) {
                spring.jump(next);
            } else {
                spring.to(next);
            }
        }
        // The kit may have moved the box since the last frame, so put it back where it was drawn.
        draw();
    }
    const written = new MutationObserver(() => follow(false));
    written.observe(node, { attributeFilter: ["style", "hidden", "data-open"] });
    // A window that changes size moves the open panel with its trigger. That is not a trip.
    const onResize = () => follow(true);
    window.addEventListener("resize", onResize);
    follow(false);
    return () => {
        written.disconnect();
        window.removeEventListener("resize", onResize);
        spring?.stop();
    };
}

/**
 * Rendered where it is written, beside the bar and not in it: a surface inside a surface is drawn solid. The top layer
 * lifts it over the page, and the kit gives it its place in the tab order.
 */
function NavigationMenuViewport({ className, ...props }: Styled<ComponentProps<typeof ViewportPart>>) {
    return (
        <ViewportPart
            align="center"
            className={cn(
                "app-shell ph-no-capture bg-app-float text-app-ink border-app-strong rounded-app-xl text-app-body border shadow-(--shadow-app-popover) outline-none",
                POPUP_MOTION,
                className
            )}
            collisionPadding={popupEdge}
            data-nav-viewport
            ref={followViewport}
            {...props}
        >
            <GlassBackdrop />
        </ViewportPart>
    );
}

function NavigationMenuContent(props: ComponentProps<typeof ContentPart>) {
    return <ContentPart data-nav-panel {...props} />;
}

export { NavigationMenu, NavigationMenuContent, NavigationMenuViewport };
