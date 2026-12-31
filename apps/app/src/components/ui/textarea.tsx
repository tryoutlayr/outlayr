import { Textarea as TextareaPrimitive } from "@ui-sdk/react/textarea";
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import type { ComponentProps, CSSProperties } from "react";

import { cn } from "@/lib/utils";
import type { Styled } from "@/lib/utils";

const textareaVariants = cva(
    "text-app-ink placeholder:text-app-muted selection:bg-app-tint text-app-body disabled:text-app-muted block max-h-[calc(var(--max-rows)*1lh+var(--frame))] min-h-[calc(var(--min-rows)*1lh+var(--frame))] w-full min-w-0 resize-none [scrollbar-width:thin] [scrollbar-color:var(--color-app-rule)_transparent] leading-6 selection:text-(--color-app-on-tint) disabled:cursor-not-allowed",
    {
        variants: {
            // `--frame` is the padding and border the row counts leave out.
            variant: {
                default:
                    "border-app-rule bg-app-input aria-invalid:border-destructive rounded-app-md disabled:border-app-disabled border px-3 py-2 shadow-(--shadow-app-panel) [--frame:calc(1rem+2px)] disabled:border-dashed disabled:shadow-none",
                ghost: "rounded-none border-0 p-0 shadow-none outline-none [--frame:0px]",
            },
        },
        defaultVariants: {
            variant: "default",
        },
    }
);

/** Grows with its text, from `minRows` to `maxRows`. */
export function Textarea({
    className,
    maxRows = 8,
    minRows = 3,
    style,
    variant,
    ...props
}: Omit<Styled<ComponentProps<typeof TextareaPrimitive>>, "style"> &
    VariantProps<typeof textareaVariants> & { maxRows?: number; minRows?: number; style?: CSSProperties }) {
    return (
        <TextareaPrimitive
            autoResize
            className={cn(textareaVariants({ variant }), className)}
            rows={minRows}
            style={{ "--max-rows": maxRows, "--min-rows": minRows, ...style }}
            {...props}
        />
    );
}
