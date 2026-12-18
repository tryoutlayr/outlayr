import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
    "group/button focus-visible:border-ring focus-visible:ring-ring/25 aria-invalid:border-destructive aria-invalid:ring-destructive/20 rounded-app-sm text-app-label inline-flex shrink-0 items-center justify-center border border-transparent bg-clip-padding font-medium whitespace-nowrap transition-[background-color,color,border-color,box-shadow,scale] duration-(--duration-app-press) ease-(--ease-app-dissolve) outline-none select-none focus-visible:ring-3 disabled:pointer-events-none disabled:opacity-50 aria-invalid:ring-3 motion-safe:active:not-aria-[haspopup]:scale-[0.97] [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
    {
        variants: {
            variant: {
                default: "bg-primary text-primary-foreground hover:bg-primary/90 shadow-(--shadow-app-tint)",
                secondary:
                    "bg-secondary text-secondary-foreground hover:bg-[color-mix(in_oklab,var(--color-secondary)_80%,transparent)]",
                outline:
                    "border-border bg-background hover:bg-muted hover:text-foreground data-popup-open:bg-muted data-popup-open:text-foreground",
                ghost: "hover:bg-muted hover:text-foreground data-popup-open:bg-muted data-popup-open:text-foreground",
                destructive: "bg-app-danger hover:bg-app-danger/90 text-white",
                link: "text-primary underline-offset-4 hover:underline",
            },
            size: {
                default: "h-app-control gap-1.5 px-3 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
                sm: "h-app-control-sm rounded-app-sm text-app-label gap-1 px-3",
                lg: "h-app-control-lg rounded-app-lg text-app-title gap-2 px-5",
                icon: "size-9",
                "icon-sm": "rounded-app-xs size-7",
            },
        },
        defaultVariants: {
            variant: "ghost",
            size: "default",
        },
    }
);

function Button({
    className,
    variant = "ghost",
    size = "default",
    ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
    return (
        <ButtonPrimitive data-slot="button" className={cn(buttonVariants({ variant, size, className }))} {...props} />
    );
}

export { Button, buttonVariants };
