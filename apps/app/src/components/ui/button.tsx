import { Button as ButtonPrimitive } from "@ui-sdk/react/button";
import type { ButtonProps as ButtonPrimitiveProps } from "@ui-sdk/react/button";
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
                    "border-border bg-background hover:bg-muted hover:text-foreground data-open:bg-muted data-open:text-foreground data-popup-open:bg-muted data-popup-open:text-foreground",
                ghost: "hover:bg-muted hover:text-foreground data-open:bg-muted data-open:text-foreground data-popup-open:bg-muted data-popup-open:text-foreground",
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

// The design canvas's button, at its 32, 34 and 44px sizes.
const panelVariants = cva(
    "focus-visible:ring-ring/40 relative inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 font-medium whitespace-nowrap transition-[background-color,color,border-color,box-shadow,scale] duration-150 outline-none select-none focus-visible:ring-[3px] active:not-disabled:scale-[0.97] disabled:cursor-default disabled:opacity-50 aria-busy:cursor-progress motion-reduce:active:scale-100 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*=size-])]:size-4",
    {
        variants: {
            variant: {
                default:
                    "bg-primary text-primary-foreground hover:not-disabled:bg-primary/90 shadow-xs inset-shadow-[0_1px_0_rgb(255_255_255/0.12)] not-focus-visible:[box-shadow:var(--shadow-app-tint)]",
                secondary: "bg-secondary text-secondary-foreground hover:not-disabled:bg-secondary/80",
                outline:
                    "border-app-edge bg-background text-foreground hover:not-disabled:bg-accent hover:not-disabled:text-accent-foreground dark:bg-input/30 border shadow-xs",
                ghost: "text-foreground hover:not-disabled:bg-accent hover:not-disabled:text-accent-foreground",
                destructive:
                    "bg-destructive hover:not-disabled:bg-destructive/90 focus-visible:ring-destructive/40 text-white shadow-xs",
                link: "text-foreground underline-offset-4 hover:underline",
            },
            size: {
                sm: "h-8 rounded-md px-3 text-[0.8125rem]",
                md: "h-app-control text-app-label/[calc(1.25/0.875)] rounded-lg px-3",
                lg: "h-11 rounded-xl px-5 text-[0.9375rem]",
                "icon-sm": "size-8 rounded-md",
                icon: "size-9 rounded-lg",
                "icon-lg": "size-11 rounded-xl [&_svg:not([class*=size-])]:size-5",
            },
        },
        defaultVariants: {
            variant: "default",
            size: "md",
        },
    }
);

type ButtonLook =
    | ({ look?: "app" } & VariantProps<typeof buttonVariants>)
    | ({ look: "panel" } & VariantProps<typeof panelVariants>);

type ButtonProps = Omit<ButtonPrimitiveProps, "className"> & ButtonLook & { className?: string };

type Press = NonNullable<ButtonPrimitiveProps["onClick"]>;

// The kit holds a button pending while a promise its handler returned runs, and keeps what the
// handler throws in its own state. No screen expects the first, and the second would hide the
// error from the page's error reporting, so the kit gets neither.
function detached(onClick: Press): Press {
    return (event, details) => {
        try {
            onClick(event, details);
        } catch (error) {
            reportError(error);
        }
    };
}

function Button({ className, look, onClick, size, variant, ...props }: ButtonProps) {
    return (
        <ButtonPrimitive
            className={cn(
                look === "panel" ? panelVariants({ size, variant }) : buttonVariants({ size, variant }),
                className
            )}
            onClick={onClick && detached(onClick)}
            {...props}
        />
    );
}

export { Button, buttonVariants };
export type { ButtonProps };
