import { Checkbox as CheckboxPrimitive } from "@base-ui/react/checkbox";

import { cn } from "@/lib/utils";

export interface CheckboxProps extends Omit<CheckboxPrimitive.Root.Props, "className"> {
    className?: string;
    label?: string;
    size?: "sm" | "md" | "lg";
}

const SIZE_CLASS = {
    sm: "size-3.5",
    md: "size-4",
    lg: "size-5 rounded-[0.375rem]",
} as const;

const CHECKBOX_CLASS =
    "group/checkbox border-app-strong bg-app-input shadow-xs dark:bg-app-edge/30 hover:not-data-disabled:border-[color-mix(in_oklab,var(--color-app-edge),var(--color-app-ink)_25%)] focus-visible:ring-2 focus-visible:ring-app-tint focus-visible:ring-offset-2 focus-visible:ring-offset-background data-checked:border-app-tint data-checked:bg-app-tint data-indeterminate:border-app-tint data-indeterminate:bg-app-tint dark:data-checked:bg-app-tint dark:data-indeterminate:bg-app-tint aria-invalid:border-app-warn aria-invalid:ring-app-warn/20 relative inline-flex shrink-0 cursor-pointer items-center justify-center rounded-[0.3rem] border p-0 outline-none transition-[background-color,border-color,box-shadow] duration-(--duration-app-press) after:absolute after:-inset-2 after:content-[''] data-disabled:cursor-not-allowed data-disabled:opacity-45 disabled:opacity-45";

export function Checkbox({ className, label, size = "md", ...props }: CheckboxProps) {
    return (
        <CheckboxPrimitive.Root
            aria-label={label}
            data-slot="checkbox"
            data-size={size}
            className={cn(CHECKBOX_CLASS, SIZE_CLASS[size], className)}
            {...props}
        >
            <CheckboxPrimitive.Indicator
                data-slot="checkbox-indicator"
                keepMounted
                className="pointer-events-none absolute inset-0 flex items-center justify-center text-(--color-app-on-tint)"
            >
                <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" className="size-[78%] overflow-visible">
                    <path
                        className="transition-[stroke-dashoffset] duration-(--duration-app-dissolve) ease-(--ease-app-dissolve) [stroke-dasharray:1] [stroke-dashoffset:1] group-data-checked/checkbox:delay-75 group-data-checked/checkbox:[stroke-dashoffset:0] motion-reduce:transition-none"
                        pathLength={1}
                        d="M3.5 8.5 6.6 11.5 12.5 4.75"
                        stroke="currentColor"
                        strokeWidth={2}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                    />
                    <path
                        className="origin-center scale-x-0 transition-transform duration-(--duration-app-press) group-data-indeterminate/checkbox:scale-x-100 motion-reduce:transition-none"
                        d="M4 8h8"
                        stroke="currentColor"
                        strokeWidth={2}
                        strokeLinecap="round"
                    />
                </svg>
            </CheckboxPrimitive.Indicator>
        </CheckboxPrimitive.Root>
    );
}
