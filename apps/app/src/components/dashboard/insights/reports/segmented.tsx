import type { ReactNode } from "react";

import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

export interface SegmentedOption<Value extends string> {
    disabled?: boolean;
    label: ReactNode;
    value: Value;
}

interface SegmentedTabsProps<Value extends string> {
    ariaLabel: string;
    className?: string;
    /** Stretches the track and gives every segment the same width. */
    full?: boolean;
    /** Keeps every label on one line instead of wrapping. */
    nowrap?: boolean;
    onChange: (value: Value) => void;
    options: readonly SegmentedOption<Value>[];
    value: Value;
}

/** The app's segmented control, built on Tabs so keyboard stepping and selection stay native. */
export function SegmentedTabs<Value extends string>({
    ariaLabel,
    className,
    full = false,
    nowrap = false,
    onChange,
    options,
    value,
}: SegmentedTabsProps<Value>) {
    return (
        <Tabs
            className={cn("min-w-0 gap-0", className)}
            onValueChange={(next) => {
                const picked = options.find((option) => option.value === next);
                if (picked && !picked.disabled) {
                    onChange(picked.value);
                }
            }}
            value={value}
        >
            <TabsList
                aria-label={ariaLabel}
                className={cn(
                    "bg-app-rail rounded-app-sm h-auto max-w-full [scrollbar-width:none] items-stretch gap-0.5 overflow-x-auto p-[3px] group-data-horizontal/tabs:h-auto [&::-webkit-scrollbar]:hidden",
                    full ? "grid w-full auto-cols-fr grid-flow-col" : "inline-flex w-fit"
                )}
                indicatorClassName="rounded-app-xs"
                variant="default"
            >
                {options.map((option) => (
                    <TabsTrigger
                        className={cn(
                            "text-muted-foreground hover:text-app-ink data-active:text-app-ink rounded-app-xs text-app-label h-auto min-h-7 min-w-0 flex-none px-2.5 py-1 font-medium",
                            nowrap ? "whitespace-nowrap" : "wrap-anywhere whitespace-normal"
                        )}
                        disabled={option.disabled}
                        key={option.value}
                        value={option.value}
                    >
                        {option.label}
                    </TabsTrigger>
                ))}
            </TabsList>
        </Tabs>
    );
}
