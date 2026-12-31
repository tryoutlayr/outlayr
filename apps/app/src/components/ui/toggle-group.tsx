import { useLayoutMirror } from "@outlayr/shared/lifecycle";
import { Toggle as TogglePrimitive, ToggleGroup as ToggleGroupPrimitive } from "@ui-sdk/react/toggle";
import type { VariantProps } from "class-variance-authority";
import { createContext, useContext, useRef, useState } from "react";
import type { ComponentProps, CSSProperties, ReactNode } from "react";

import { GlassLens } from "@/components/ui/glass";
import { toggleVariants } from "@/components/ui/toggle";
import { observeSelection } from "@/lib/selection";
import type { Selection } from "@/lib/selection";
import { cn } from "@/lib/utils";
import type { Styled } from "@/lib/utils";

const ToggleGroupContext = createContext<
    VariantProps<typeof toggleVariants> & {
        spacing?: number;
        multiple?: boolean;
    }
>({
    size: "default",
    variant: "default",
    spacing: 2,
});

function ToggleGroup<Value extends string>({
    className,
    variant,
    size,
    spacing = 2,
    multiple = false,
    children,
    style,
    ...props
}: Omit<Styled<ComponentProps<typeof ToggleGroupPrimitive<Value>>>, "style"> &
    VariantProps<typeof toggleVariants> & { children?: ReactNode; spacing?: number; style?: CSSProperties }) {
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
            data-variant={variant}
            data-size={size}
            data-spacing={spacing}
            multiple={multiple}
            style={{ gap: `${spacing * 0.25}rem`, ...style }}
            className={cn(
                "group/toggle-group rounded-app-sm data-[size=sm]:rounded-app-xs relative isolate flex w-fit max-w-full min-w-0 [scrollbar-width:none] flex-row items-center data-horizontal:not-data-fits:overflow-x-auto data-vertical:flex-col data-vertical:items-stretch",
                className
            )}
            {...props}
        >
            {!multiple && box && (
                <GlassLens {...box} animated kind="selection" className="peer/selection rounded-app-xs" />
            )}
            {/* oxlint-disable-next-line react/jsx-no-constructed-context-values -- the compiler caches this value, and useMemo is banned here. */}
            <ToggleGroupContext.Provider value={{ variant, size, spacing, multiple }}>
                {children}
            </ToggleGroupContext.Provider>
        </ToggleGroupPrimitive>
    );
}

function ToggleGroupItem({
    className,
    variant = "default",
    size = "default",
    ...props
}: Styled<ComponentProps<typeof TogglePrimitive>> & VariantProps<typeof toggleVariants>) {
    const context = useContext(ToggleGroupContext);
    return (
        <TogglePrimitive
            data-variant={context.variant || variant}
            data-size={context.size || size}
            data-spacing={context.spacing}
            className={cn(
                "group-data-horizontal/toggle-group:data-[spacing=0]:first-of-type:rounded-l-app-sm group-data-vertical/toggle-group:data-[spacing=0]:first-of-type:rounded-t-app-sm group-data-horizontal/toggle-group:data-[spacing=0]:last-of-type:rounded-r-app-sm group-data-vertical/toggle-group:data-[spacing=0]:last-of-type:rounded-b-app-sm shrink-0 group-data-[spacing=0]/toggle-group:rounded-none group-data-[spacing=0]/toggle-group:px-2 focus:z-10 focus-visible:z-10 group-data-[spacing=0]/toggle-group:has-data-[icon=inline-end]:pr-1.5 group-data-[spacing=0]/toggle-group:has-data-[icon=inline-start]:pl-1.5 group-data-horizontal/toggle-group:data-[spacing=0]:data-[variant=outline]:border-l-0 group-data-vertical/toggle-group:data-[spacing=0]:data-[variant=outline]:border-t-0 group-data-horizontal/toggle-group:data-[spacing=0]:data-[variant=outline]:first-of-type:border-l group-data-vertical/toggle-group:data-[spacing=0]:data-[variant=outline]:first-of-type:border-t",
                toggleVariants({
                    variant: context.variant || variant,
                    size: context.size || size,
                }),
                // The server cannot measure, so until the pill mounts the pressed option wears its exact resting look.
                !context.multiple &&
                    "data-pressed:border-transparent data-pressed:bg-[color-mix(in_srgb,var(--color-app-tint)_14%,var(--color-app-group))] data-pressed:shadow-[inset_0_0_0_1px_var(--color-app-edge),var(--shadow-app-segment)] peer-data-[glass]/selection:data-pressed:shadow-none",
                "peer-data-[glass]/selection:bg-transparent peer-data-[glass]/selection:hover:bg-transparent focus-visible:ring-inset peer-data-[glass]/selection:data-pressed:border-transparent peer-data-[glass]/selection:data-pressed:bg-transparent",
                className
            )}
            {...props}
        />
    );
}

export { ToggleGroup, ToggleGroupItem };
