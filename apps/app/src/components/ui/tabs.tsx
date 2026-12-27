"use client";

import { Tabs as TabsPrimitive } from "@base-ui/react/tabs";
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import type { ReactNode } from "react";

import { observeSelection } from "@/lib/selection";
import { createSpring } from "@/lib/spring";
import { cn } from "@/lib/utils";

import { GlassTabLens } from "./glass";

function Tabs({ className, orientation = "horizontal", ...props }: TabsPrimitive.Root.Props) {
    return (
        <TabsPrimitive.Root
            data-slot="tabs"
            orientation={orientation}
            className={cn("group/tabs flex min-w-0 gap-2 data-horizontal:flex-col", className)}
            {...props}
        />
    );
}

const tabsListVariants = cva(
    "group/tabs-list text-muted-foreground rounded-app-sm relative isolate inline-flex w-fit max-w-full [scrollbar-width:none] items-center justify-center-safe p-[3px] data-horizontal:overflow-x-auto data-vertical:h-fit data-vertical:flex-col data-[variant=line]:rounded-none",
    {
        variants: {
            variant: {
                default: "bg-app-fill",
                line: "gap-1 bg-transparent",
            },
            size: {
                default: "group-data-horizontal/tabs:h-8",
                input: "group-data-horizontal/tabs:h-app-control",
            },
        },
        defaultVariants: {
            variant: "default",
            size: "default",
        },
    }
);

// Base UI types its refs as nullable, though React 19 calls a ref with a cleanup only on mount.
const watchList = (list: HTMLElement | null) => (list ? observeSelection(list) : undefined);

function TabsList({
    children,
    className,
    indicatorClassName,
    underline = "below",
    variant = "default",
    size = "default",
    ...props
}: TabsPrimitive.List.Props &
    VariantProps<typeof tabsListVariants> & {
        /** Styles the travelling active background (or underline, for `line`), not the tab itself. */
        indicatorClassName?: string;
        size?: "default" | "input";
        /** Where a `line` underline sits: just below the tab, or on its bottom edge. */
        underline?: "below" | "flush";
    }) {
    return (
        <TabsPrimitive.List
            ref={watchList}
            data-slot="tabs-list"
            data-variant={variant}
            data-size={size}
            className={cn(tabsListVariants({ variant, size }), className)}
            {...props}
        >
            {children}
            {variant === "line" ? (
                <TabsPrimitive.Indicator
                    data-slot="tabs-indicator"
                    data-underline={underline}
                    className={cn(
                        "bg-app-ink pointer-events-none absolute top-0 left-0 h-0.5 w-(--active-tab-width) translate-x-(--active-tab-left)",
                        underline === "below"
                            ? "translate-y-[calc(var(--active-tab-top)+var(--active-tab-height)+3px)]"
                            : "translate-y-[calc(var(--active-tab-top)+var(--active-tab-height)-2px)]",
                        indicatorClassName
                    )}
                    renderBeforeHydration
                />
            ) : (
                <GlassTabLens className={indicatorClassName} />
            )}
        </TabsPrimitive.List>
    );
}

function TabsTrigger({ className, ...props }: TabsPrimitive.Tab.Props) {
    return (
        <TabsPrimitive.Tab
            data-slot="tabs-trigger"
            className={cn(
                "text-app-muted not-data-active:hover:text-app-ink focus-visible:border-app-tint focus-visible:ring-app-tint/25 focus-visible:outline-app-tint data-active:text-app-ink rounded-app-xs text-app-label relative inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-1.5 border border-transparent px-1.5 py-0.5 font-medium whitespace-nowrap transition-[color,box-shadow] focus-visible:ring-2 focus-visible:outline-1 focus-visible:-outline-offset-2 focus-visible:ring-inset disabled:pointer-events-none disabled:opacity-50 has-data-[icon=inline-end]:pr-1 has-data-[icon=inline-start]:pl-1 aria-disabled:pointer-events-none aria-disabled:opacity-50 data-vertical:w-full data-vertical:justify-start [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
                className
            )}
            {...props}
        />
    );
}

function followPanelHeight(content: HTMLDivElement) {
    const viewport = content.parentElement;
    if (!viewport) {
        return;
    }
    let target = content.offsetHeight;
    const spring = createSpring({ height: target }, "glide", ({ height }) => {
        viewport.style.height = height === target ? "" : `${height}px`;
        viewport.style.overflowY = height === target ? "" : "clip";
    });
    const resize = new ResizeObserver(() => {
        const next = content.offsetHeight;
        if (target !== next) {
            viewport.style.height ||= `${target}px`;
            viewport.style.overflowY = "clip";
            target = next;
            spring.to({ height: next });
        }
    });
    resize.observe(content);
    return () => {
        resize.disconnect();
        spring.stop();
    };
}

/** Eases the height when the content below a tab list changes size, so what follows does not jump. */
function TabsPanels({ children }: { children: ReactNode }) {
    return (
        <div className="min-w-0">
            <div className="flow-root" ref={followPanelHeight}>
                {children}
            </div>
        </div>
    );
}

function TabsContent({ className, ...props }: TabsPrimitive.Panel.Props) {
    return (
        <TabsPrimitive.Panel
            data-slot="tabs-content"
            // The first panel paints at once; only a swap dissolves.
            render={(panel, { tabActivationDirection }) => (
                <div {...panel} data-motion={tabActivationDirection === "none" ? undefined : "dissolve"} />
            )}
            className={cn("flex-1 text-sm outline-none data-ending-style:hidden", className)}
            {...props}
        />
    );
}

export { Tabs, TabsList, TabsTrigger, TabsContent, TabsPanels, tabsListVariants };
