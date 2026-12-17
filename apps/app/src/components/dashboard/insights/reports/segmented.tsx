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
    onChange: (value: Value) => void;
    options: readonly SegmentedOption<Value>[];
    value: Value;
}

/** The app's segmented control, built on Tabs so keyboard stepping and selection stay native. */
export function SegmentedTabs<Value extends string>({
    ariaLabel,
    className,
    full = false,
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
                    "bg-app-rail rounded-app-sm h-auto gap-0.5 p-[3px] group-data-horizontal/tabs:h-auto",
                    full ? "grid w-full auto-cols-fr grid-flow-col" : "inline-flex w-fit"
                )}
                variant="default"
            >
                {options.map((option) => (
                    <TabsTrigger
                        className="text-muted-foreground hover:text-app-ink data-active:bg-app-group data-active:text-app-ink rounded-app-xs text-app-label h-7 min-w-0 flex-none px-2.5 font-medium wrap-anywhere whitespace-normal group-data-[variant=default]/tabs-list:data-active:shadow-(--shadow-app-segment)"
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
