"use client";

import { Tabs as TabsPrimitive } from "@base-ui/react/tabs";
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

import { GlassTabLens } from "./glass";

function Tabs({ className, orientation = "horizontal", ...props }: TabsPrimitive.Root.Props) {
    return (
        <TabsPrimitive.Root
            data-slot="tabs"
            data-orientation={orientation}
            className={cn("group/tabs flex gap-2 data-horizontal:flex-col", className)}
            {...props}
        />
    );
}

const tabsListVariants = cva(
    "group/tabs-list text-muted-foreground relative isolate inline-flex w-fit items-center justify-center rounded-lg p-[3px] group-data-vertical/tabs:h-fit group-data-vertical/tabs:flex-col data-[variant=line]:rounded-none",
    {
        variants: {
            variant: {
                default: "bg-muted",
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

// The active tab's background or underline is one element that travels between tabs instead of fading per tab.
const tabsIndicatorVariants = cva(
    "pointer-events-none absolute top-0 left-0 -z-1 w-(--active-tab-width) translate-x-(--active-tab-left) transition-[translate,width,height] duration-(--duration-app-dissolve) ease-(--ease-app-dissolve)",
    {
        variants: {
            variant: {
                default:
                    "bg-background dark:border-input dark:bg-input/30 h-(--active-tab-height) translate-y-(--active-tab-top) rounded-md border border-transparent shadow-sm",
                // Measured from the tab's top, not the list's bottom: a wrapping list outgrows its fixed height.
                line: "bg-foreground h-0.5",
            },
            underline: {
                below: "",
                flush: "",
            },
        },
        compoundVariants: [
            {
                className: "translate-y-[calc(var(--active-tab-top)+var(--active-tab-height)+3px)]",
                underline: "below",
                variant: "line",
            },
            {
                className: "translate-y-[calc(var(--active-tab-top)+var(--active-tab-height)-2px)]",
                underline: "flush",
                variant: "line",
            },
        ],
        defaultVariants: {
            underline: "below",
            variant: "default",
        },
    }
);

function TabsList({
    children,
    className,
    glass = false,
    indicatorClassName,
    underline = "below",
    variant = "default",
    size = "default",
    ...props
}: TabsPrimitive.List.Props &
    VariantProps<typeof tabsListVariants> & {
        glass?: boolean;
        /** Styles the travelling active background (or underline, for `line`), not the tab itself. */
        indicatorClassName?: string;
        size?: "default" | "input";
        /** Where a `line` underline sits: just below the tab, or on its bottom edge. */
        underline?: "below" | "flush";
    }) {
    return (
        <TabsPrimitive.List
            data-slot="tabs-list"
            data-variant={variant}
            data-size={size}
            className={cn(tabsListVariants({ variant, size }), className)}
            {...props}
        >
            {children}
            {glass ? (
                <GlassTabLens className={indicatorClassName} />
            ) : (
                <TabsPrimitive.Indicator
                    data-slot="tabs-indicator"
                    className={cn(tabsIndicatorVariants({ underline, variant }), indicatorClassName)}
                    renderBeforeHydration
                />
            )}
        </TabsPrimitive.List>
    );
}

function TabsTrigger({ className, ...props }: TabsPrimitive.Tab.Props) {
    return (
        <TabsPrimitive.Tab
            data-slot="tabs-trigger"
            className={cn(
                "text-foreground/60 hover:text-foreground focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:outline-ring dark:text-muted-foreground dark:hover:text-foreground data-active:text-foreground dark:data-active:text-foreground relative inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-1.5 rounded-md border border-transparent px-1.5 py-0.5 text-sm font-medium whitespace-nowrap transition-[color,box-shadow] group-data-vertical/tabs:w-full group-data-vertical/tabs:justify-start focus-visible:ring-[3px] focus-visible:outline-1 disabled:pointer-events-none disabled:opacity-50 has-data-[icon=inline-end]:pr-1 has-data-[icon=inline-start]:pl-1 aria-disabled:pointer-events-none aria-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
                className
            )}
            {...props}
        />
    );
}

function TabsContent({ className, ...props }: TabsPrimitive.Panel.Props) {
    return (
        <TabsPrimitive.Panel
            data-slot="tabs-content"
            className={cn("flex-1 text-sm outline-none", className)}
            {...props}
        />
    );
}

export { Tabs, TabsList, TabsTrigger, TabsContent, tabsListVariants };
