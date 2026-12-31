import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import {
    Select as SelectRoot,
    SelectGroup as SelectGroupPart,
    SelectGroupLabel,
    SelectItem as SelectItemPart,
    SelectItemIndicator,
    SelectSeparator as SelectSeparatorPart,
    SelectTrigger as SelectTriggerPart,
    SelectValue as SelectValuePart,
} from "@ui-sdk/react/select";
import type { SelectProps } from "@ui-sdk/react/select";
import { useContext } from "react";
import type { ComponentProps, ReactNode } from "react";

import { ignoreWindowBlur } from "@/components/ui/popup-container";
import { SpaciousSelect } from "@/components/ui/select-content";
import { cn } from "@/lib/utils";

export { SelectContent } from "@/components/ui/select-content";

/**
 * As these selects were before the kit: the page behind neither scrolls nor takes the pointer, and the arrow keys stop
 * at the first and last row.
 */
function Select<Value = string>({
    loop = false,
    modal = true,
    onOpenChange,
    variant = "default",
    ...props
}: SelectProps<Value> & { variant?: "default" | "spacious" }) {
    return (
        <SpaciousSelect.Provider value={variant === "spacious"}>
            <SelectRoot<Value> loop={loop} modal={modal} onOpenChange={ignoreWindowBlur(onOpenChange)} {...props} />
        </SpaciousSelect.Provider>
    );
}

function SelectGroup({ className, ...props }: ComponentProps<typeof SelectGroupPart>) {
    return (
        <SelectGroupPart
            className={cn(useContext(SpaciousSelect) ? "flex flex-col" : "scroll-my-1 p-1", className)}
            {...props}
        />
    );
}

function SelectValue({ className, ...props }: ComponentProps<typeof SelectValuePart>) {
    return <SelectValuePart className={cn("flex min-w-0 flex-1 items-center gap-2 text-left", className)} {...props} />;
}

function SelectTrigger({
    className,
    size = "default",
    children,
    ...props
}: Omit<ComponentProps<typeof SelectTriggerPart>, "children"> & {
    children?: ReactNode;
    size?: "sm" | "default";
}) {
    const spacious = useContext(SpaciousSelect);
    return (
        <SelectTriggerPart
            data-size={size}
            className={cn(
                spacious
                    ? "border-app-rule bg-app-input text-app-body text-app-ink focus-visible:border-app-tint focus-visible:ring-app-tint/22 dark:focus-visible:ring-app-tint/22 aria-invalid:border-app-warn h-app-control rounded-app-sm data-open:border-app-strong flex w-fit min-w-0 cursor-pointer items-center gap-2 border px-3 text-left shadow-(--shadow-app-panel) transition-[border-color,box-shadow,background-color] duration-(--duration-app-press) ease-(--ease-app-dissolve) outline-none focus-visible:ring-3 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0"
                    : "border-app-rule bg-app-input text-app-body text-app-ink placeholder:text-app-muted focus-visible:border-app-tint focus-visible:ring-app-tint/22 aria-invalid:border-app-warn rounded-app-sm data-placeholder:text-app-muted data-[size=default]:h-app-control data-[size=sm]:h-app-control-sm flex w-full min-w-0 items-center justify-between gap-2 border px-3 shadow-(--shadow-app-panel) outline-none select-none focus-visible:ring-3 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
                className
            )}
            {...props}
        >
            {children}
            {!spacious && (
                <HugeiconsIcon
                    aria-hidden
                    icon={ArrowDown01Icon}
                    strokeWidth={1.6}
                    className="text-app-muted pointer-events-none size-4"
                />
            )}
        </SelectTriggerPart>
    );
}

function SelectIcon({ className, children, ...props }: ComponentProps<"span">) {
    return (
        <span
            aria-hidden
            data-slot="select-icon"
            className={cn("text-app-muted flex shrink-0 items-center", className)}
            {...props}
        >
            {children ?? <HugeiconsIcon icon={ArrowDown01Icon} size={16} />}
        </span>
    );
}

function SelectLabel({ className, ...props }: ComponentProps<typeof SelectGroupLabel>) {
    return (
        <SelectGroupLabel
            className={cn("text-app-caption text-app-muted px-2 py-1.5 font-medium", className)}
            {...props}
        />
    );
}

function SelectItem<Value = string>({
    className,
    children,
    ...props
}: Omit<ComponentProps<typeof SelectItemPart<Value>>, "children"> & { children?: ReactNode }) {
    const spacious = useContext(SpaciousSelect);
    return (
        <SelectItemPart
            className={cn(
                spacious
                    ? "data-disabled:text-app-muted data-highlighted:bg-app-highlight data-highlighted:text-app-ink rounded-app-sm text-app-body flex min-h-9 cursor-default items-center gap-2 px-3 py-1.5 outline-none select-none data-disabled:pointer-events-none"
                    : "text-app-body data-highlighted:bg-app-highlight data-highlighted:text-app-ink not-data-[variant=destructive]:data-highlighted:**:text-app-ink rounded-app-sm relative flex w-full cursor-default items-center gap-2 py-1 pr-8 pl-2 outline-hidden select-none data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
                className
            )}
            {...props}
        >
            <div className={spacious ? "min-w-0 flex-1 wrap-anywhere" : "flex flex-1 shrink-0 gap-2 whitespace-nowrap"}>
                {children}
            </div>
            <SelectItemIndicator
                className={
                    spacious
                        ? "text-app-ink ms-auto flex shrink-0 items-center"
                        : "text-app-tint pointer-events-none absolute right-2 flex size-4 items-center justify-center"
                }
            >
                <HugeiconsIcon icon={Tick02Icon} strokeWidth={2} size={16} className="pointer-events-none" />
            </SelectItemIndicator>
        </SelectItemPart>
    );
}

function SelectSeparator({ className, ...props }: ComponentProps<typeof SelectSeparatorPart>) {
    return (
        <SelectSeparatorPart
            className={cn(
                useContext(SpaciousSelect)
                    ? "bg-app-rule my-1.5 h-px w-full"
                    : "bg-app-rule pointer-events-none -mx-1 my-1 h-px",
                className
            )}
            {...props}
        />
    );
}

export { Select, SelectGroup, SelectIcon, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue };
