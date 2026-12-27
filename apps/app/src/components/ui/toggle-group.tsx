import { Toggle as TogglePrimitive } from "@base-ui/react/toggle";
import { ToggleGroup as ToggleGroupPrimitive } from "@base-ui/react/toggle-group";
import { useLayoutMirror } from "@outlayr/shared/lifecycle";
import type { VariantProps } from "class-variance-authority";
import { createContext, useContext, useRef, useState } from "react";

import { GlassLens } from "@/components/ui/glass";
import { toggleVariants } from "@/components/ui/toggle";
import { observeSelection } from "@/lib/selection";
import type { Selection } from "@/lib/selection";
import { cn } from "@/lib/utils";

type ToggleGroupVariants = Omit<VariantProps<typeof toggleVariants>, "variant"> & {
    variant?: VariantProps<typeof toggleVariants>["variant"] | "segmented";
};

const ToggleGroupContext = createContext<
    ToggleGroupVariants & {
        spacing?: number;
        orientation?: "horizontal" | "vertical";
        multiple?: boolean;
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
    multiple = false,
    orientation = "horizontal",
    children,
    style,
    ...props
}: ToggleGroupPrimitive.Props<Value> &
    ToggleGroupVariants & {
        spacing?: number;
        orientation?: "horizontal" | "vertical";
    }) {
    const group = useRef<HTMLDivElement>(null);
    const [box, setBox] = useState<Selection | null>(null);
    useLayoutMirror([multiple], () => {
        if (!multiple && group.current) {
            return observeSelection(group.current, setBox);
        }
    });
    return (
        <ToggleGroupPrimitive
            ref={group}
            data-slot="toggle-group"
            data-variant={variant}
            data-size={size}
            data-spacing={spacing}
            orientation={orientation}
            multiple={multiple}
            style={variant === "segmented" ? style : { gap: `${spacing * 0.25}rem`, ...style }}
            className={cn(
                "relative isolate max-w-full min-w-0 [scrollbar-width:none] data-horizontal:not-data-fits:overflow-x-auto",
                variant === "segmented"
                    ? "bg-app-fill text-app-muted rounded-app-sm inline-grid auto-cols-fr grid-flow-col items-stretch p-[3px] data-vertical:grid-flow-row data-vertical:auto-rows-fr"
                    : "group/toggle-group rounded-app-sm data-[size=sm]:rounded-app-xs flex w-fit flex-row items-center data-vertical:flex-col data-vertical:items-stretch",
                className
            )}
            {...props}
        >
            {!multiple && box && (
                <GlassLens {...box} animated kind="selection" className="peer/selection rounded-app-xs" />
            )}
            {/* oxlint-disable-next-line react/jsx-no-constructed-context-values -- the compiler caches this value, and useMemo is banned here. */}
            <ToggleGroupContext.Provider value={{ variant, size, spacing, orientation, multiple }}>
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
                    ? "text-app-muted not-data-pressed:hover:text-app-ink data-pressed:text-app-on-selected focus-visible:ring-app-tint/25 rounded-app-xs text-app-label data-pressed:bg-app-selected inline-flex min-h-7 min-w-0 cursor-pointer items-center justify-center border-0 bg-transparent px-2.5 font-medium wrap-anywhere whitespace-normal transition-[background-color,color,box-shadow] duration-(--duration-app-press) ease-(--ease-app-dissolve) outline-none focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-50"
                    : cn(
                          "group-data-horizontal/toggle-group:data-[spacing=0]:first-of-type:rounded-l-app-sm group-data-vertical/toggle-group:data-[spacing=0]:first-of-type:rounded-t-app-sm group-data-horizontal/toggle-group:data-[spacing=0]:last-of-type:rounded-r-app-sm group-data-vertical/toggle-group:data-[spacing=0]:last-of-type:rounded-b-app-sm shrink-0 group-data-[spacing=0]/toggle-group:rounded-none group-data-[spacing=0]/toggle-group:px-2 focus:z-10 focus-visible:z-10 group-data-[spacing=0]/toggle-group:has-data-[icon=inline-end]:pr-1.5 group-data-[spacing=0]/toggle-group:has-data-[icon=inline-start]:pl-1.5 group-data-horizontal/toggle-group:data-[spacing=0]:data-[variant=outline]:border-l-0 group-data-vertical/toggle-group:data-[spacing=0]:data-[variant=outline]:border-t-0 group-data-horizontal/toggle-group:data-[spacing=0]:data-[variant=outline]:first-of-type:border-l group-data-vertical/toggle-group:data-[spacing=0]:data-[variant=outline]:first-of-type:border-t",
                          toggleVariants({
                              variant: context.variant || variant,
                              size: context.size || size,
                          })
                      ),
                // The server cannot measure, so until the pill mounts the pressed option wears its exact resting look.
                !context.multiple &&
                    "data-pressed:border-transparent data-pressed:bg-[color-mix(in_srgb,var(--color-app-tint)_14%,var(--color-app-group))] data-pressed:shadow-[inset_0_0_0_1px_var(--color-app-edge),var(--shadow-app-segment)] peer-data-[glass]/selection:data-pressed:shadow-none",
                "peer-data-[glass]/selection:bg-transparent peer-data-[glass]/selection:hover:bg-transparent focus-visible:ring-inset peer-data-[glass]/selection:data-pressed:border-transparent peer-data-[glass]/selection:data-pressed:bg-transparent",
                className
            )}
            {...props}
        >
            {children}
        </TogglePrimitive>
    );
}

export { ToggleGroup, ToggleGroupItem };
