import { Toggle as TogglePrimitive } from "@ui-sdk/react/toggle";
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";
import type { Styled } from "@/lib/utils";

const toggleVariants = cva(
    "group/toggle text-app-label text-app-ink hover:bg-app-fill not-data-pressed:hover:text-app-ink data-pressed:bg-app-selected data-pressed:text-app-on-selected focus-visible:border-app-tint focus-visible:ring-app-tint/22 aria-invalid:border-app-warn aria-invalid:ring-app-warn/20 rounded-app-sm data-pressed:border-app-tint/35 inline-flex items-center justify-center gap-1 font-medium whitespace-nowrap transition-[background-color,color,border-color,box-shadow,scale] duration-(--duration-app-press) ease-(--ease-app-dissolve) outline-none focus-visible:ring-3 disabled:pointer-events-none disabled:opacity-50 motion-safe:active:scale-[0.97] [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
    {
        variants: {
            variant: {
                default: "bg-transparent",
                outline: "border-app-edge bg-app-bg data-pressed:border-app-tint/35 border",
            },
            size: {
                default:
                    "h-app-control-sm min-w-app-control-sm gap-1.5 px-3 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
                sm: "text-app-label rounded-app-xs h-7 min-w-7 gap-1 px-2.5 has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
                lg: "h-app-control min-w-app-control gap-1.5 px-3 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
            },
        },
        defaultVariants: {
            variant: "default",
            size: "default",
        },
    }
);

function Toggle({
    className,
    variant = "default",
    size = "default",
    ...props
}: Styled<ComponentProps<typeof TogglePrimitive>> & VariantProps<typeof toggleVariants>) {
    return <TogglePrimitive className={cn(toggleVariants({ variant, size, className }))} {...props} />;
}

export { Toggle, toggleVariants };
