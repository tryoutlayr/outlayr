import { InputGroup as InputGroupPrimitive } from "@ui-sdk/react/input";
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { InputProps } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const inputGroupVariants = cva(
    "group/input group/input-group border-app-rule bg-app-input has-[[data-slot=input]:focus-visible]:outline-app-focus has-[[aria-invalid=true]]:border-destructive has-[[data-slot=input]:disabled]:border-app-disabled flex w-full min-w-0 items-center border shadow-(--shadow-app-panel) has-[[data-slot=input]:disabled]:border-dashed has-[[data-slot=input]:disabled]:shadow-none has-[[data-slot=input]:focus-visible]:outline-2 has-[[data-slot=input]:focus-visible]:outline-offset-1",
    {
        variants: {
            size: {
                sm: "h-app-control-sm rounded-app-sm",
                default: "h-app-control rounded-app-md",
                lg: "h-app-control-lg rounded-app-lg",
            },
        },
        defaultVariants: {
            size: "default",
        },
    }
);

function InputGroup({
    className,
    size,
    ...props
}: Omit<ComponentProps<typeof InputGroupPrimitive>, "className"> &
    VariantProps<typeof inputGroupVariants> & { className?: string }) {
    return (
        <InputGroupPrimitive
            className={cn(inputGroupVariants({ size }), className)}
            data-size={size ?? "default"}
            {...props}
        />
    );
}

// Closer to the text it belongs to than to the edge, and a button in it closer to the edge than a word.
const ADDON =
    "text-app-muted text-app-label flex shrink-0 cursor-text items-center gap-1.5 px-3 font-medium select-none has-[>button]:px-1.5 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4";

const ADDON_ENDS = { "inline-end": "order-last -ms-1.5", "inline-start": "order-first -me-1.5" };

function InputGroupAddon({
    align = "inline-start",
    className,
    ...props
}: ComponentProps<"div"> & { align?: keyof typeof ADDON_ENDS }) {
    return (
        <div
            data-slot="input-group-addon"
            data-align={align}
            className={cn(ADDON, ADDON_ENDS[align], className)}
            {...props}
        />
    );
}

const inputGroupButtonVariants = cva("text-app-label flex items-center gap-2 shadow-none", {
    variants: {
        size: {
            xs: "rounded-app-xs h-6 gap-1 px-1.5 [&>svg:not([class*='size-'])]:size-3.5",
            sm: "",
            "icon-xs": "rounded-app-xs size-6 p-0 has-[>svg]:p-0",
            "icon-sm": "size-8 p-0 has-[>svg]:p-0",
        },
    },
    defaultVariants: {
        size: "xs",
    },
});

function InputGroupButton({
    className,
    type = "button",
    variant = "ghost",
    size = "xs",
    ...props
}: Omit<ComponentProps<typeof Button>, "size" | "type"> &
    VariantProps<typeof inputGroupButtonVariants> & {
        type?: "button" | "submit" | "reset";
    }) {
    return (
        <Button
            type={type}
            data-size={size}
            variant={variant}
            className={cn(inputGroupButtonVariants({ size }), className)}
            {...props}
        />
    );
}

function InputGroupText({ className, ...props }: ComponentProps<"span">) {
    return (
        <span
            className={cn(
                "text-app-label text-app-muted flex items-center gap-2 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4",
                className
            )}
            {...props}
        />
    );
}

/** The group is its box and sets its size. */
function InputGroupInput({ className, ...props }: Omit<InputProps, "size">) {
    return (
        <Input
            className={cn(
                "group-data-[size=sm]/input:text-app-label group-data-[size=lg]/input:text-[0.9375rem]",
                className
            )}
            {...props}
        />
    );
}

export { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput, InputGroupText };
