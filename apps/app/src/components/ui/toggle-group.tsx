import { Toggle as TogglePrimitive } from "@base-ui/react/toggle";
import { ToggleGroup as ToggleGroupPrimitive } from "@base-ui/react/toggle-group";
import type { VariantProps } from "class-variance-authority";
import { createContext, useContext } from "react";

import { toggleVariants } from "@/components/ui/toggle";
import { cn } from "@/lib/utils";

type ToggleGroupVariants = Omit<VariantProps<typeof toggleVariants>, "variant"> & {
    variant?: VariantProps<typeof toggleVariants>["variant"] | "segmented";
};

const ToggleGroupContext = createContext<
    ToggleGroupVariants & {
        spacing?: number;
        orientation?: "horizontal" | "vertical";
    }
>({
    size: "default",
    variant: "default",
    spacing: 2,
    orientation: "horizontal",
});

function ToggleGroup<Value extends string>({
    className,
    variant,
    size,
    spacing = 2,
    orientation = "horizontal",
    children,
    style,
    ...props
}: ToggleGroupPrimitive.Props<Value> &
    ToggleGroupVariants & {
        spacing?: number;
        orientation?: "horizontal" | "vertical";
    }) {
    return (
        <ToggleGroupPrimitive
            data-slot="toggle-group"
            data-variant={variant}
            data-size={size}
            data-spacing={spacing}
            data-orientation={orientation}
            style={variant === "segmented" ? style : { gap: `${spacing * 0.25}rem`, ...style }}
            className={cn(
                variant === "segmented"
                    ? "bg-app-fill text-app-muted rounded-app-sm inline-grid auto-cols-fr grid-flow-col items-stretch p-[3px]"
                    : "group/toggle-group rounded-app-sm data-[size=sm]:rounded-app-xs flex w-fit flex-row items-center data-vertical:flex-col data-vertical:items-stretch",
                className
            )}
            {...props}
        >
            {/* oxlint-disable-next-line react/jsx-no-constructed-context-values -- the compiler caches this value, and useMemo is banned here. */}
            <ToggleGroupContext.Provider value={{ variant, size, spacing, orientation }}>
                {children}
            </ToggleGroupContext.Provider>
        </ToggleGroupPrimitive>
    );
}

function ToggleGroupItem({
    className,
    children,
    variant = "default",
    size = "default",
    ...props
}: TogglePrimitive.Props & VariantProps<typeof toggleVariants>) {
    const context = useContext(ToggleGroupContext);
    return (
        <TogglePrimitive
            data-slot="toggle-group-item"
            data-variant={context.variant || variant}
            data-size={context.size || size}
            data-spacing={context.spacing}
            className={cn(
                context.variant === "segmented"
                    ? "text-app-muted hover:text-app-ink data-pressed:text-app-ink focus-visible:ring-app-tint/25 rounded-app-xs text-app-label inline-flex h-7 min-w-0 cursor-pointer items-center justify-center border-0 bg-transparent px-2.5 font-medium whitespace-nowrap transition-[background-color,color,box-shadow] duration-(--duration-app-press) ease-(--ease-app-dissolve) outline-none focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-50 data-pressed:bg-[color-mix(in_oklab,var(--color-app-ink)_11%,var(--color-app-float))] data-pressed:shadow-(--shadow-app-segment)"
                    : cn(
                          "group-data-horizontal/toggle-group:data-[spacing=0]:first:rounded-l-app-sm group-data-vertical/toggle-group:data-[spacing=0]:first:rounded-t-app-sm group-data-horizontal/toggle-group:data-[spacing=0]:last:rounded-r-app-sm group-data-vertical/toggle-group:data-[spacing=0]:last:rounded-b-app-sm shrink-0 group-data-[spacing=0]/toggle-group:rounded-none group-data-[spacing=0]/toggle-group:px-2 focus:z-10 focus-visible:z-10 group-data-[spacing=0]/toggle-group:has-data-[icon=inline-end]:pr-1.5 group-data-[spacing=0]/toggle-group:has-data-[icon=inline-start]:pl-1.5 group-data-horizontal/toggle-group:data-[spacing=0]:data-[variant=outline]:border-l-0 group-data-vertical/toggle-group:data-[spacing=0]:data-[variant=outline]:border-t-0 group-data-horizontal/toggle-group:data-[spacing=0]:data-[variant=outline]:first:border-l group-data-vertical/toggle-group:data-[spacing=0]:data-[variant=outline]:first:border-t",
                          toggleVariants({
                              variant: context.variant || variant,
                              size: context.size || size,
                          })
                      ),
                className
            )}
            {...props}
        >
            {children}
        </TogglePrimitive>
    );
}

export { ToggleGroup, ToggleGroupItem };
