import { InputGroup as InputGroupPrimitive } from "@ui-sdk/react/input";
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import { createContext, useContext } from "react";
import type { ComponentProps } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { InputProps } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type Variant = "default" | "spaced" | "panel";

/** The group's variant, for the parts inside it: "panel" is the design canvas's input group. */
const InputGroupVariant = createContext<Variant>("default");

const panelVariants = cva(
    "group/input border-input bg-background dark:bg-input/30 has-[input:focus-visible]:border-ring has-[input:focus-visible]:ring-ring/30 has-[input[aria-invalid=true]]:border-destructive has-[input[aria-invalid=true]]:ring-destructive/20 flex w-full min-w-0 items-center rounded-lg border shadow-xs transition-[border-color,box-shadow] has-[input:disabled]:opacity-50 has-[input:focus-visible]:ring-[3px]",
    {
        variants: {
            size: {
                sm: "h-8",
                md: "h-9",
                lg: "h-11 rounded-xl",
            },
        },
        defaultVariants: {
            size: "md",
        },
    }
);

type InputGroupProps = Omit<ComponentProps<typeof InputGroupPrimitive>, "className"> & { className?: string } & (
        | { variant?: "default" | "spaced" }
        | ({ variant: "panel" } & VariantProps<typeof panelVariants>)
    );

function InputGroup({ className, ...props }: InputGroupProps) {
    if (props.variant === "panel") {
        const { size, variant, ...panel } = props;
        return (
            <InputGroupVariant value={variant}>
                <InputGroupPrimitive
                    className={cn(panelVariants({ size }), className)}
                    data-size={size ?? "md"}
                    {...panel}
                />
            </InputGroupVariant>
        );
    }
    const { variant = "default", ...group } = props;
    return (
        <InputGroupVariant value={variant}>
            <InputGroupPrimitive
                className={cn(
                    variant === "spaced"
                        ? "border-app-rule bg-app-input text-app-ink focus-within:border-app-tint focus-within:ring-app-tint/22 aria-invalid:border-app-warn has-[[aria-invalid=true]]:border-app-warn h-app-control rounded-app-sm flex w-full min-w-0 items-center gap-2 border px-0 shadow-(--shadow-app-panel) transition-[border-color,box-shadow] outline-none has-[:disabled]:opacity-50 has-[:focus-visible]:ring-3"
                        : "group/input-group border-app-rule bg-app-input h-app-control rounded-app-sm has-[[data-slot=input]:focus-visible]:border-app-tint has-[[data-slot=input]:focus-visible]:ring-app-tint/22 has-[[data-slot][aria-invalid=true]]:border-app-warn has-[[data-slot][aria-invalid=true]]:ring-app-warn/20 relative flex w-full min-w-0 items-center border shadow-(--shadow-app-panel) transition-[border-color,box-shadow] outline-none has-disabled:opacity-50 has-[[data-slot=input]:focus-visible]:ring-3 has-[[data-slot][aria-invalid=true]]:ring-3 has-[>[data-align=block-end]]:h-auto has-[>[data-align=block-end]]:flex-col has-[>[data-align=block-start]]:h-auto has-[>[data-align=block-start]]:flex-col has-[>textarea]:h-auto has-[>[data-align=block-end]]:[&>input]:pt-3 has-[>[data-align=block-start]]:[&>input]:pb-3 has-[>[data-align=inline-end]]:[&>input]:pr-1.5 has-[>[data-align=inline-start]]:[&>input]:pl-1.5",
                    className
                )}
                {...group}
            />
        </InputGroupVariant>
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

const ADDON: Record<Exclude<Variant, "default">, (end: boolean) => string> = {
    // Padded to the group's size, and closer to the text it belongs to than to the edge.
    panel: (end) =>
        cn(
            "text-muted-foreground [&_kbd]:bg-muted flex shrink-0 cursor-text items-center gap-1.5 px-3 text-sm select-none group-data-[size=lg]/input:px-3.5 group-data-[size=sm]/input:px-2.5 [&_kbd]:rounded [&_kbd]:border [&_kbd]:px-1.5 [&_kbd]:font-sans [&_kbd]:text-xs [&_svg]:pointer-events-none [&_svg:not([class*=size-])]:size-4",
            end ? "order-last -ms-1.5" : "order-first -me-1.5"
        ),
    spaced: (end) =>
        cn(
            "text-app-muted flex shrink-0 items-center gap-1.5 ps-3 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4",
            end && "order-last ps-0 pe-3"
        ),
};

function InputGroupAddon({
    className,
    align = "inline-start",
    ...props
}: ComponentProps<"div"> & VariantProps<typeof inputGroupAddonVariants>) {
    const variant = useContext(InputGroupVariant);
    return (
        <div
            data-slot="input-group-addon"
            data-align={align}
            className={cn(
                variant === "default" ? inputGroupAddonVariants({ align }) : ADDON[variant](align === "inline-end"),
                className
            )}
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
}: Omit<Extract<ComponentProps<typeof Button>, { look?: "app" }>, "look" | "size" | "type"> &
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

const CONTROL: Record<Exclude<Variant, "panel">, string> = {
    default:
        "flex-1 rounded-none border-0 bg-transparent shadow-none focus-visible:ring-0 disabled:bg-transparent aria-invalid:ring-0",
    spaced: "text-app-body text-app-ink placeholder:text-muted-foreground h-full min-w-0 flex-1 border-0 bg-transparent px-3 shadow-none outline-none focus-visible:ring-0 disabled:cursor-not-allowed",
};

function InputGroupInput({ className, size, ...props }: Omit<Extract<InputProps, { look?: "app" }>, "look">) {
    const variant = useContext(InputGroupVariant);
    if (variant === "panel") {
        // The canvas's group sets the size of the input inside it.
        return <Input className={className} look="panel" {...props} />;
    }
    return <Input className={cn(CONTROL[variant], className)} size={size} {...props} />;
}

export { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput, InputGroupText };
