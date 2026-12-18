import { Radio as RadioPrimitive } from "@base-ui/react/radio";
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

export interface RadioGroupProps extends Omit<RadioGroupPrimitive.Props<string>, "className" | "orientation"> {
    className?: string;
    orientation?: "vertical" | "horizontal";
}

export interface RadioProps extends Omit<RadioPrimitive.Root.Props<string>, "className"> {
    className?: string;
    label?: string;
    size?: "sm" | "md" | "lg";
}

function RadioGroupRoot({ className, orientation = "vertical", ...props }: RadioGroupProps) {
    return (
        <RadioGroupPrimitive
            aria-orientation={orientation}
            data-slot="radio-group"
            data-orientation={orientation}
            className={cn(
                "flex gap-3 data-[orientation=horizontal]:flex-row data-[orientation=horizontal]:flex-wrap data-[orientation=vertical]:flex-col",
                className
            )}
            {...props}
        />
    );
}

const RADIO_SIZE_CLASS = {
    sm: "size-3.5",
    md: "size-4 data-checked:border-[1.5px]",
    lg: "size-5 data-checked:border-2",
} as const;

const RADIO_CLASS =
    "group/radio border-app-strong bg-app-input shadow-xs dark:bg-app-edge/30 hover:not-data-disabled:border-[color-mix(in_oklab,var(--color-app-edge),var(--color-app-ink)_25%)] focus-visible:ring-2 focus-visible:ring-app-tint focus-visible:ring-offset-2 focus-visible:ring-offset-background data-checked:border-app-tint data-checked:bg-app-tint aria-invalid:border-app-warn relative inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full border outline-none transition-[border-color,border-width,box-shadow] duration-(--duration-app-dissolve) after:absolute after:-inset-2 after:content-[''] data-disabled:cursor-not-allowed data-disabled:opacity-45 disabled:opacity-45";

export function Radio({ className, label, size = "md", ...props }: RadioProps) {
    return (
        <RadioPrimitive.Root
            aria-label={label}
            data-slot="radio"
            data-size={size}
            className={cn(RADIO_CLASS, RADIO_SIZE_CLASS[size], className)}
            {...props}
        >
            <RadioPrimitive.Indicator
                data-slot="radio-indicator"
                keepMounted
                className="bg-app-tint pointer-events-none size-1.5 scale-0 rounded-full transition-transform duration-(--duration-app-settle) ease-(--ease-app-settle) group-data-checked/radio:scale-100 motion-reduce:transition-none"
            />
        </RadioPrimitive.Root>
    );
}

function RadioCard({ className, children, ...props }: RadioPrimitive.Root.Props<string> & { className?: string }) {
    return (
        <RadioPrimitive.Root
            data-slot="radio-card"
            className={cn(
                "group/card border-app-rule bg-app-bg dark:bg-app-edge/20 focus-visible:ring-app-tint focus-visible:ring-offset-background data-checked:border-app-tint rounded-app-lg relative flex w-full min-w-0 cursor-pointer items-start gap-3 overflow-hidden border p-3.5 text-start shadow-xs outline-none select-none hover:not-data-disabled:border-[color-mix(in_oklab,var(--color-app-rule),var(--color-app-ink)_18%)] focus-visible:ring-2 focus-visible:ring-offset-2 data-checked:shadow-[0_0_0_1px_var(--color-app-tint)] data-disabled:cursor-not-allowed data-disabled:opacity-50",
                className
            )}
            {...props}
        >
            <span
                aria-hidden="true"
                data-slot="radio-card-indicator"
                className="border-app-edge bg-app-bg group-data-checked/card:border-app-tint relative z-10 mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full border transition-[border-color,border-width] duration-(--duration-app-dissolve) group-data-checked/card:border-[1.5px]"
            >
                <span className="bg-app-tint size-[46%] scale-0 rounded-full transition-transform duration-(--duration-app-settle) ease-(--ease-app-settle) group-data-checked/card:scale-100 motion-reduce:transition-none" />
            </span>
            {children}
        </RadioPrimitive.Root>
    );
}

function RadioCardBody({ className, ...props }: ComponentProps<"span">) {
    return (
        <span
            data-slot="radio-card-body"
            className={cn("relative z-10 flex min-w-0 flex-1 flex-col gap-0.5", className)}
            {...props}
        />
    );
}

function RadioCardTitle({ className, ...props }: ComponentProps<"span">) {
    return (
        <span
            data-slot="radio-card-title"
            className={cn("text-app-body text-app-ink leading-5 font-medium", className)}
            {...props}
        />
    );
}

function RadioCardDescription({ className, ...props }: ComponentProps<"span">) {
    return (
        <span
            data-slot="radio-card-description"
            className={cn("text-app-label text-app-muted leading-5", className)}
            {...props}
        />
    );
}

function RadioCardAside({ className, ...props }: ComponentProps<"span">) {
    return (
        <span
            data-slot="radio-card-aside"
            className={cn(
                "text-app-body text-app-ink relative z-10 ms-auto shrink-0 font-medium tabular-nums",
                className
            )}
            {...props}
        />
    );
}

const RadioGroup = Object.assign(RadioGroupRoot, {
    Item: Radio,
    Card: RadioCard,
    CardBody: RadioCardBody,
    CardTitle: RadioCardTitle,
    CardDescription: RadioCardDescription,
    CardAside: RadioCardAside,
});

export { RadioGroup };
