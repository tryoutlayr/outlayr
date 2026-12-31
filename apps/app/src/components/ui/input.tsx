import { Input as InputPrimitive } from "@ui-sdk/react/input";
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

// The design canvas's input. Alone it is the box; in an input group the group is, and sets the size.
const panelVariants = cva(
    "text-foreground placeholder:text-muted-foreground/80 selection:bg-primary selection:text-primary-foreground file:text-foreground not-in-data-[slot=input-group]:border-input not-in-data-[slot=input-group]:bg-background dark:not-in-data-[slot=input-group]:bg-input/30 not-in-data-[slot=input-group]:focus-visible:border-ring not-in-data-[slot=input-group]:focus-visible:ring-ring/30 aria-invalid:not-in-data-[slot=input-group]:border-destructive aria-invalid:not-in-data-[slot=input-group]:ring-destructive/20 w-full min-w-0 bg-transparent outline-none not-in-data-[slot=input-group]:rounded-lg not-in-data-[slot=input-group]:border not-in-data-[slot=input-group]:shadow-xs not-in-data-[slot=input-group]:transition-[border-color,box-shadow] group-data-[size=lg]/input:px-3.5 group-data-[size=lg]/input:text-[0.9375rem] group-data-[size=sm]/input:px-2.5 group-data-[size=sm]/input:text-[0.8125rem] file:me-3 file:border-0 file:bg-transparent file:text-sm file:font-medium not-in-data-[slot=input-group]:focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50 in-data-[slot=input-group]:h-full",
    {
        variants: {
            size: {
                sm: "h-8 px-2.5 text-[0.8125rem]",
                md: "h-9 px-3 text-sm",
                lg: "h-11 px-3.5 text-[0.9375rem]",
            },
        },
        defaultVariants: {
            size: "md",
        },
    }
);

// Each look has its own `size`: the canvas's is a step of its scale, ours is the native width in characters.
type InputLook = { look?: "app"; size?: number } | ({ look: "panel" } & VariantProps<typeof panelVariants>);

type InputProps = Omit<ComponentProps<typeof InputPrimitive>, "className" | "size"> &
    InputLook & { className?: string };

/** The app's single-line field on the input surface. */
function Input({ className, type = "text", ...props }: InputProps) {
    if (props.look === "panel") {
        const { look: _look, size, ...panel } = props;
        return <InputPrimitive className={cn(panelVariants({ size }), className)} type={type} {...panel} />;
    }
    const { look: _look, ...app } = props;
    return (
        <InputPrimitive
            className={cn(
                "border-app-rule bg-app-input text-app-body text-app-ink placeholder:text-muted-foreground focus-visible:border-app-tint focus-visible:ring-app-tint/22 aria-invalid:border-app-warn h-app-control rounded-app-sm w-full min-w-0 border px-3 shadow-(--shadow-app-panel) outline-none focus-visible:ring-3 disabled:pointer-events-none disabled:opacity-50",
                className
            )}
            type={type}
            {...app}
        />
    );
}

export { Input };
export type { InputProps };
