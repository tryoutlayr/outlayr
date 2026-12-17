"use client";

import { Radio as RadioPrimitive } from "@base-ui/react/radio";
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group";

import { cn } from "@/lib/utils";

function RadioGroup<Value>({ className, ...props }: RadioGroupPrimitive.Props<Value>) {
    return (
        <RadioGroupPrimitive
            data-slot="radio-group"
            className={cn("flex min-w-0 flex-col gap-2", className)}
            {...props}
        />
    );
}

function RadioGroupItem({ children, className, ...props }: RadioPrimitive.Root.Props) {
    return (
        <RadioPrimitive.Root
            data-slot="radio-group-item"
            className={cn(
                "border-app-strong bg-app-input data-checked:border-app-tint data-checked:bg-app-tint focus-visible:ring-app-tint/25 aria-invalid:border-app-warn rounded-app-lg grid size-4 shrink-0 cursor-pointer place-items-center border p-0 outline-none focus-visible:ring-3 disabled:opacity-45 data-disabled:cursor-not-allowed data-disabled:opacity-45",
                className
            )}
            {...props}
        >
            {children}
            <RadioPrimitive.Indicator
                data-slot="radio-group-indicator"
                className="block size-1.5 rounded-full bg-(--color-app-on-tint)"
            />
        </RadioPrimitive.Root>
    );
}

export { RadioGroup, RadioGroupItem };
