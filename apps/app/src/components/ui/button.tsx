import { Button as ButtonPrimitive } from "@ui-sdk/react/button";
import type { ButtonProps as ButtonPrimitiveProps } from "@ui-sdk/react/button";
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
    "group/button aria-invalid:border-destructive aria-disabled:not-aria-busy:not-data-pending:text-app-muted disabled:not-aria-busy:not-data-pending:text-app-muted relative inline-flex shrink-0 cursor-pointer items-center justify-center border border-transparent bg-clip-padding font-medium whitespace-nowrap transition-[background-color,color,border-color,box-shadow,scale] duration-(--duration-app-press) ease-(--ease-app-dissolve) select-none disabled:pointer-events-none disabled:not-aria-busy:not-data-pending:border-transparent disabled:not-aria-busy:not-data-pending:bg-transparent aria-busy:cursor-progress aria-disabled:not-aria-busy:not-data-pending:border-transparent aria-disabled:not-aria-busy:not-data-pending:bg-transparent motion-safe:active:not-aria-[haspopup]:scale-[0.97] [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
    {
        variants: {
            variant: {
                default:
                    "bg-primary text-primary-foreground hover:bg-primary/90 aria-busy:shadow-[inset_0_0_0_2px_color-mix(in_srgb,currentColor_24%,transparent)] data-pending:shadow-[inset_0_0_0_2px_color-mix(in_srgb,currentColor_24%,transparent)]",
                secondary: "bg-app-well text-app-ink hover:bg-app-well-hover data-open:bg-app-well-hover",
                outline: "border-app-edge bg-app-input text-app-ink hover:bg-muted data-open:bg-muted",
                ghost: "hover:bg-app-highlight hover:text-foreground data-open:bg-app-highlight data-open:text-foreground",
                destructive:
                    "bg-app-danger hover:bg-app-danger/90 text-(--color-app-on-danger) aria-busy:shadow-[inset_0_0_0_2px_color-mix(in_srgb,currentColor_24%,transparent)] data-pending:shadow-[inset_0_0_0_2px_color-mix(in_srgb,currentColor_24%,transparent)]",
                link: "text-foreground underline-offset-4 hover:underline",
            },
            size: {
                default: "h-app-control rounded-app-md text-app-body gap-1.5 px-4",
                sm: "h-app-control-sm rounded-app-sm text-app-label gap-1.5 px-3",
                lg: "h-app-control-lg rounded-app-lg gap-2 px-5 text-[0.9375rem]",
                icon: "rounded-app-md size-9",
                "icon-sm": "rounded-app-xs size-7",
                "icon-md": "rounded-app-sm size-8",
                "icon-lg": "rounded-app-lg size-11 [&_svg:not([class*='size-'])]:size-5",
            },
        },
        defaultVariants: {
            variant: "default",
            size: "default",
        },
    }
);

type ButtonProps = Omit<ButtonPrimitiveProps, "className"> &
    VariantProps<typeof buttonVariants> & { className?: string };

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

/** With no `variant` it is the main action, filled. A surface has one. */
function Button({ className, onClick, size, variant, ...props }: ButtonProps) {
    return (
        <ButtonPrimitive
            className={cn(buttonVariants({ size, variant }), className)}
            onClick={onClick && detached(onClick)}
            {...props}
        />
    );
}

export { Button, buttonVariants };
export type { ButtonProps };
