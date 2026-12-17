import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import { createContext, useContext } from "react";
import type { ComponentProps } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

const SpacedInputGroup = createContext(false);

function InputGroup({
    className,
    variant = "default",
    ...props
}: ComponentProps<"div"> & { variant?: "default" | "spaced" }) {
    const spaced = variant === "spaced";
    return (
        <SpacedInputGroup.Provider value={spaced}>
            <div
                data-slot="input-group"
                className={cn(
                    spaced
                        ? "border-app-rule bg-app-input text-app-ink focus-within:border-app-tint focus-within:ring-app-tint/22 aria-invalid:border-app-warn has-[[aria-invalid=true]]:border-app-warn h-app-control rounded-app-sm flex w-full min-w-0 items-center gap-2 border px-0 shadow-(--shadow-app-panel) transition-[border-color,box-shadow] outline-none has-[:disabled]:opacity-50 has-[:focus-visible]:ring-3"
                        : "group/input-group border-app-rule bg-app-input h-app-control rounded-app-sm has-[[data-slot=input-group-control]:focus-visible]:border-app-tint has-[[data-slot=input-group-control]:focus-visible]:ring-app-tint/22 has-[[data-slot][aria-invalid=true]]:border-app-warn has-[[data-slot][aria-invalid=true]]:ring-app-warn/20 relative flex w-full min-w-0 items-center border shadow-(--shadow-app-panel) transition-[border-color,box-shadow] outline-none has-disabled:opacity-50 has-[[data-slot=input-group-control]:focus-visible]:ring-3 has-[[data-slot][aria-invalid=true]]:ring-3 has-[>[data-align=block-end]]:h-auto has-[>[data-align=block-end]]:flex-col has-[>[data-align=block-start]]:h-auto has-[>[data-align=block-start]]:flex-col has-[>textarea]:h-auto has-[>[data-align=block-end]]:[&>input]:pt-3 has-[>[data-align=block-start]]:[&>input]:pb-3 has-[>[data-align=inline-end]]:[&>input]:pr-1.5 has-[>[data-align=inline-start]]:[&>input]:pl-1.5",
                    className
                )}
                {...props}
            />
        </SpacedInputGroup.Provider>
    );
}

const inputGroupAddonVariants = cva(
    "text-app-label text-app-muted [&>kbd]:rounded-app-xs flex h-auto cursor-text items-center justify-center gap-2 py-1.5 font-medium select-none group-data-[disabled=true]/input-group:opacity-50 [&>svg:not([class*='size-'])]:size-4",
    {
        variants: {
            align: {
                "inline-start": "order-first pl-2",
                "inline-end": "order-last pr-2",
                "block-start":
                    "order-first w-full justify-start px-2.5 pt-2 group-has-[>input]/input-group:pt-2 [.border-b]:pb-2",
                "block-end":
                    "order-last w-full justify-start px-2.5 pb-2 group-has-[>input]/input-group:pb-2 [.border-t]:pt-2",
            },
        },
        defaultVariants: {
            align: "inline-start",
        },
    }
);

function InputGroupAddon({
    className,
    align = "inline-start",
    ...props
}: ComponentProps<"div"> & VariantProps<typeof inputGroupAddonVariants>) {
    return (
        // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- clicking the addon's padding focuses its input, like a label does.
        <div
            data-slot="input-group-addon"
            data-align={align}
            className={cn(
                useContext(SpacedInputGroup)
                    ? cn(
                          "text-app-muted flex shrink-0 items-center gap-1.5 ps-3 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4",
                          align === "inline-end" && "order-last ps-0 pe-3"
                      )
                    : inputGroupAddonVariants({ align }),
                className
            )}
            onClick={(event) => {
                if (event.target instanceof Element && event.target.closest("button")) {
                    return;
                }
                event.currentTarget.parentElement?.querySelector("input")?.focus();
            }}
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

function InputGroupInput({ className, ...props }: ComponentProps<"input">) {
    return (
        <Input
            data-slot="input-group-control"
            className={cn(
                useContext(SpacedInputGroup)
                    ? "text-app-body text-app-ink placeholder:text-muted-foreground h-full min-w-0 flex-1 border-0 bg-transparent px-3 shadow-none outline-none focus-visible:ring-0 disabled:cursor-not-allowed"
                    : "flex-1 rounded-none border-0 bg-transparent shadow-none focus-visible:ring-0 disabled:bg-transparent aria-invalid:ring-0",
                className
            )}
            {...props}
        />
    );
}

function InputGroupTextarea({ className, ...props }: ComponentProps<"textarea">) {
    return (
        <Textarea
            data-slot="input-group-control"
            className={cn(
                "flex-1 resize-none rounded-none border-0 bg-transparent py-2 shadow-none focus-visible:ring-0 disabled:bg-transparent aria-invalid:ring-0",
                className
            )}
            {...props}
        />
    );
}

export { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput, InputGroupText, InputGroupTextarea };
