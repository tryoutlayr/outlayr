import { Field } from "@base-ui/react/field";
import { useLayoutMirror } from "@outlayr/shared/lifecycle";
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import { useRef } from "react";
import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/lib/utils";

const textareaVariants = cva(
    "text-app-ink placeholder:text-app-muted selection:bg-app-tint block w-full min-w-0 [scrollbar-width:thin] [scrollbar-color:var(--color-app-rule)_transparent] outline-none selection:text-(--color-app-on-tint) disabled:cursor-not-allowed disabled:opacity-50",
    {
        variants: {
            variant: {
                default:
                    "border-app-rule bg-app-input focus-visible:border-app-tint focus-visible:ring-app-tint/22 aria-invalid:border-app-warn aria-invalid:ring-app-warn/20 rounded-app-sm border px-3 py-2 shadow-(--shadow-app-panel) focus-visible:ring-3",
                ghost: "rounded-none border-0 p-0 shadow-none",
            },
            size: {
                sm: "text-app-label leading-5",
                md: "text-app-body leading-6",
                lg: "text-app-title leading-7",
            },
            autoResize: {
                true: "resize-none",
                false: "resize-y",
            },
        },
        defaultVariants: {
            variant: "default",
            size: "md",
            autoResize: true,
        },
    }
);

interface TextareaProps
    extends Omit<ComponentProps<"textarea">, "size" | "ref">, VariantProps<typeof textareaVariants> {
    autoResize?: boolean;
    maxRows?: number;
    minRows?: number;
}

export interface TextareaFieldProps extends TextareaProps {
    error?: ReactNode;
    hint?: ReactNode;
    invalid?: boolean;
    label?: ReactNode;
}

function TextareaControl({
    autoResize = true,
    className,
    defaultValue,
    maxRows = 8,
    minRows = 2,
    onInput,
    rows,
    size = "md",
    style,
    value,
    variant = "default",
    ...props
}: TextareaProps) {
    const field = useRef<HTMLElement | null>(null);
    const fit = () => {
        const node = field.current;
        if (!(node instanceof HTMLTextAreaElement) || !autoResize) {
            return;
        }
        const computed = getComputedStyle(node);
        const line = Number.parseFloat(computed.lineHeight) || 20;
        const frame =
            Number.parseFloat(computed.paddingTop) +
            Number.parseFloat(computed.paddingBottom) +
            Number.parseFloat(computed.borderTopWidth) +
            Number.parseFloat(computed.borderBottomWidth);
        node.style.height = "auto";
        const wanted =
            node.scrollHeight +
            Number.parseFloat(computed.borderTopWidth) +
            Number.parseFloat(computed.borderBottomWidth);
        const min = line * minRows + frame;
        const max = line * Math.max(maxRows, minRows) + frame;
        node.style.height = `${Math.min(Math.max(wanted, min), max)}px`;
        node.style.overflowY = wanted > max ? "auto" : "hidden";
    };
    useLayoutMirror([autoResize, className, maxRows, minRows, size, value, variant], () => {
        fit();
    });
    return (
        <Field.Control
            ref={field}
            data-slot="textarea"
            className={cn(textareaVariants({ variant, size, autoResize }), className)}
            defaultValue={defaultValue}
            style={style}
            value={value}
            render={(controlProps) => (
                <textarea
                    {...controlProps}
                    rows={autoResize ? minRows : rows}
                    onInput={(event) => {
                        onInput?.(event);
                        fit();
                    }}
                    {...props}
                />
            )}
        />
    );
}

export function Textarea({
    className,
    defaultValue,
    error,
    hint,
    invalid = false,
    label,
    minRows = 3,
    onChange,
    value,
    variant,
    ...props
}: TextareaFieldProps) {
    const footer = error ?? hint;
    const box = (
        <TextareaControl
            aria-invalid={invalid || undefined}
            className={className}
            defaultValue={defaultValue}
            minRows={minRows}
            onChange={onChange}
            value={value}
            variant={variant}
            {...props}
        />
    );
    // A nested Field would steal the control id from an outer Field's label.
    if (!label && !footer) {
        return box;
    }
    return (
        <Field.Root className="flex w-full min-w-0 flex-col gap-2" invalid={invalid}>
            {label ? (
                <Field.Label className="text-app-body text-app-ink leading-5 font-medium">{label}</Field.Label>
            ) : null}
            {box}
            {footer ? (
                <div className="text-app-caption mt-1.5 flex justify-between gap-3">
                    <span className={invalid ? "text-app-warn" : "text-app-muted"}>{footer}</span>
                </div>
            ) : null}
        </Field.Root>
    );
}
