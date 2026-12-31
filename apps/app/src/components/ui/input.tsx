import { Input as InputPrimitive } from "@ui-sdk/react/input";
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

// Alone it is the box. In an input group the group is, and sets the size.
const inputVariants = cva(
    "text-app-ink placeholder:text-app-muted selection:bg-primary selection:text-primary-foreground not-in-data-[slot=input-group]:border-app-rule not-in-data-[slot=input-group]:bg-app-input aria-invalid:not-in-data-[slot=input-group]:border-destructive not-in-data-[slot=input-group]:disabled:border-app-disabled disabled:text-app-muted w-full min-w-0 bg-transparent not-in-data-[slot=input-group]:border not-in-data-[slot=input-group]:shadow-(--shadow-app-panel) disabled:cursor-not-allowed not-in-data-[slot=input-group]:disabled:border-dashed not-in-data-[slot=input-group]:disabled:shadow-none in-data-[slot=input-group]:h-full in-data-[slot=input-group]:outline-none",
    {
        variants: {
            size: {
                sm: "h-app-control-sm text-app-label rounded-app-sm px-2.5",
                default: "h-app-control text-app-body rounded-app-md px-3",
                lg: "h-app-control-lg rounded-app-lg px-3.5 text-[0.9375rem]",
            },
        },
        defaultVariants: {
            size: "default",
        },
    }
);

type InputProps = Omit<ComponentProps<typeof InputPrimitive>, "className" | "size"> &
    VariantProps<typeof inputVariants> & {
        className?: string;
        /** The native width, in characters. */
        characters?: number;
    };

/** The app's single-line field. */
function Input({ characters, className, size, type = "text", ...props }: InputProps) {
    return (
        <InputPrimitive className={cn(inputVariants({ size }), className)} size={characters} type={type} {...props} />
    );
}

export { Input };
export type { InputProps };
