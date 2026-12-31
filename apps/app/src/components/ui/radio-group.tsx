"use client";

import { Radio as RadioPrimitive, RadioGroup as RadioGroupPrimitive, RadioIndicator } from "@ui-sdk/react/radio";
import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/lib/utils";
import type { Styled } from "@/lib/utils";

function RadioGroup({ className, ...props }: Styled<ComponentProps<typeof RadioGroupPrimitive>>) {
    return <RadioGroupPrimitive className={cn("flex min-w-0 flex-col gap-2", className)} {...props} />;
}

function RadioGroupItem({
    children,
    className,
    ...props
}: Styled<ComponentProps<typeof RadioPrimitive>> & { children?: ReactNode }) {
    return (
        <RadioPrimitive
            className={cn(
                "border-app-strong bg-app-input dark:border-app-ghost dark:data-checked:border-app-tint data-checked:border-app-tint data-checked:bg-app-tint aria-invalid:border-destructive rounded-app-lg grid size-4 shrink-0 cursor-pointer place-items-center border p-0 text-start disabled:opacity-45 data-disabled:cursor-not-allowed data-disabled:opacity-45",
                className
            )}
            {...props}
        >
            {children}
            <RadioIndicator className="block size-1.5 rounded-full bg-(--color-app-on-tint)" />
        </RadioPrimitive>
    );
}

export { RadioGroup, RadioGroupItem };
