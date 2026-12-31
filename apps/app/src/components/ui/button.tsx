import { Button as ButtonPrimitive } from "@ui-sdk/react/button";
import type { ButtonProps as ButtonPrimitiveProps } from "@ui-sdk/react/button";
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
    "group/button off:text-app-muted aria-invalid:border-destructive relative inline-flex shrink-0 cursor-pointer items-center justify-center border border-transparent bg-clip-padding font-medium whitespace-nowrap transition-[background-color,color,border-color,box-shadow,scale] duration-(--duration-app-press) ease-(--ease-app-dissolve) select-none disabled:pointer-events-none aria-busy:cursor-progress data-pending:cursor-progress motion-safe:active:not-aria-[haspopup]:not-data-pending:scale-[0.97] [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
    {
        variants: {
            variant: {
                default:
                    "bg-primary text-primary-foreground hover:bg-primary/90 off:bg-primary/10 aria-busy:shadow-[inset_0_0_0_2px_color-mix(in_srgb,currentColor_24%,transparent)] data-pending:shadow-[inset_0_0_0_2px_color-mix(in_srgb,currentColor_24%,transparent)]",
                secondary:
                    "bg-app-well text-app-ink hover:bg-app-well-hover data-open:bg-app-well-hover off:bg-app-well/50",
                outline:
                    "border-app-edge bg-app-input text-app-ink hover:bg-muted data-open:bg-muted off:border-app-rule off:bg-transparent",
                ghost: "hover:bg-app-highlight hover:text-foreground data-open:bg-app-highlight data-open:text-foreground off:bg-transparent",
                destructive:
                    "bg-app-danger hover:bg-app-danger/90 off:bg-app-danger/10 text-(--color-app-on-danger) aria-busy:shadow-[inset_0_0_0_2px_color-mix(in_srgb,currentColor_24%,transparent)] data-pending:shadow-[inset_0_0_0_2px_color-mix(in_srgb,currentColor_24%,transparent)]",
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
    VariantProps<typeof buttonVariants> & {
        /**
         * Work the button waits for, in place of `onClick`: it ignores presses and keeps focus until it settles.
         * Never a navigation, which stays pending for good when a draft guard cancels it.
         */
        action?: () => Promise<void> | undefined;
        className?: string;
    };

type Press = NonNullable<ButtonPrimitiveProps["onClick"]>;

// The kit keeps what a handler throws in its own state, where the page's error reporting never sees it.
function reported(press: Press): Press {
    return (event, details) => {
        try {
            return press(event, details);
        } catch (error) {
            reportError(error);
        }
    };
}

/** With no `variant` it is the main action, filled. A surface has one. */
function Button({ action, className, onClick, size, variant, ...props }: ButtonProps) {
    let press: Press | undefined;
    if (action) {
        press = () => action()?.catch(reportError);
    } else if (onClick) {
        // The kit would hold a button for any promise, so an `onClick` hands it none.
        press = (event, details) => {
            onClick(event, details);
        };
    }
    return (
        <ButtonPrimitive
            className={cn(buttonVariants({ size, variant }), className)}
            onClick={press && reported(press)}
            // The kit says its own word after a second, in English only.
            pendingAnnouncement=""
            {...props}
        />
    );
}

export { Button, buttonVariants };
export type { ButtonProps };
