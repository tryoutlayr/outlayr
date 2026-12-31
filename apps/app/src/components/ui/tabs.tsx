"use client";

import { TabsIndicator, TabsList as TabsListPart, TabsPanel, Tabs as TabsRoot, TabsTab } from "@ui-sdk/react/tabs";
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import { createContext, useContext } from "react";
import type { ComponentProps, ReactNode } from "react";

import { selectionRef } from "@/lib/selection";
import { createSpring } from "@/lib/spring";
import { cn } from "@/lib/utils";
import type { Styled } from "@/lib/utils";

import { GlassTabLens, GlassTabRest } from "./glass";

function Tabs<Value extends string>({
    // Arrows only move focus and Enter selects, because a tab here can swap a whole list or write the URL.
    activation = "manual",
    className,
    orientation = "horizontal",
    ...props
}: Styled<ComponentProps<typeof TabsRoot<Value>>>) {
    return (
        <TabsRoot
            activation={activation}
            orientation={orientation}
            className={cn("group/tabs flex min-w-0 gap-2 data-horizontal:flex-col", className)}
            {...props}
        />
    );
}

const tabsListVariants = cva(
    "group/tabs-list text-muted-foreground rounded-app-sm relative isolate inline-flex w-fit max-w-full min-w-0 [scrollbar-width:none] items-center justify-center-safe p-[3px] data-horizontal:not-data-fits:overflow-x-auto data-vertical:h-fit data-vertical:flex-col data-[variant=line]:rounded-none",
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

type Marker = Pick<ComponentProps<typeof TabsList>, "indicatorClassName" | "variant">;
const MarkerContext = createContext<Marker>({});

function TabsList({
    children,
    className,
    indicatorClassName,
    variant = "default",
    size = "default",
    ...props
}: Styled<Omit<ComponentProps<typeof TabsListPart>, "children">> &
    VariantProps<typeof tabsListVariants> & {
        children?: ReactNode;
        /** Styles the travelling active background (or underline, for `line`), not the tab itself. */
        indicatorClassName?: string;
        size?: "default" | "input";
    }) {
    return (
        <TabsListPart
            ref={selectionRef}
            data-variant={variant}
            data-size={size}
            className={cn(tabsListVariants({ variant, size }), className)}
            {...props}
        >
            {/* oxlint-disable-next-line react/jsx-no-constructed-context-values -- the compiler caches this value, and useMemo is banned here. */}
            <MarkerContext.Provider value={{ indicatorClassName, variant }}>{children}</MarkerContext.Provider>
            {variant === "line" ? (
                // The kit shows and hides this mark. `observeSelection` places it on whole pixels, so 2px stay sharp.
                <TabsIndicator
                    data-underline=""
                    className={cn(
                        "bg-app-ink pointer-events-none absolute top-0 left-0 h-0.5 not-data-visible:hidden",
                        indicatorClassName
                    )}
                />
            ) : (
                <GlassTabLens className={indicatorClassName} />
            )}
        </TabsListPart>
    );
}

/** The server cannot measure, so until the marker is placed the selected tab wears its exact resting look. */
function MarkerAtRest() {
    const { indicatorClassName, variant } = useContext(MarkerContext);
    return variant === "line" ? (
        <span
            aria-hidden="true"
            // Layout alone places it, because a transform or a clip blurs 2px. It wears the tab's own borders: the top
            // one stands the bar (`after`) on the tab's outer edge, and `before` covers the border at the end.
            className={cn(
                "bg-app-ink pointer-events-none absolute end-0 top-full box-content h-0 w-full [border-inline-width:inherit] [border-top-width:inherit] border-transparent bg-clip-content group-data-measured/tabs-list:hidden before:absolute before:start-full before:bottom-0 before:h-0.5 before:[border-inline-width:inherit] before:border-transparent before:bg-inherit after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-inherit",
                indicatorClassName
            )}
        />
    ) : (
        <GlassTabRest className={indicatorClassName} />
    );
}

function TabsTrigger({ children, className, ...props }: Styled<ComponentProps<typeof TabsTab>>) {
    return (
        <TabsTab
            className={cn(
                "text-app-muted not-data-selected:hover:text-app-ink focus-visible:border-app-tint focus-visible:ring-app-tint/25 focus-visible:outline-app-tint data-selected:text-app-on-selected group-data-[variant=line]/tabs-list:data-selected:text-app-ink rounded-app-xs text-app-label relative inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-1.5 border border-transparent px-1.5 py-0.5 font-medium whitespace-nowrap transition-[color,box-shadow] focus-visible:ring-2 focus-visible:outline-1 focus-visible:-outline-offset-2 focus-visible:ring-inset has-data-[icon=inline-end]:pr-1 has-data-[icon=inline-start]:pl-1 aria-disabled:pointer-events-none aria-disabled:opacity-50 data-vertical:w-full data-vertical:justify-start [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
                className
            )}
            {...props}
        >
            {(state) => (
                <>
                    {state.selected ? <MarkerAtRest /> : null}
                    {children}
                </>
            )}
        </TabsTab>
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
        viewport.style.height = "";
        viewport.style.overflowY = "";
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

function TabsContent({ className, ...props }: Styled<ComponentProps<typeof TabsPanel>>) {
    return (
        <TabsPanel
            // The first panel paints at once; only a swap dissolves.
            render={(panel) => (
                <div {...panel} data-motion={panel["data-activation-direction"] === "none" ? undefined : "dissolve"} />
            )}
            className={cn("flex-1 text-sm outline-none data-ending-style:hidden", className)}
            {...props}
        />
    );
}

export { Tabs, TabsList, TabsTrigger, TabsContent, TabsPanels, tabsListVariants };
