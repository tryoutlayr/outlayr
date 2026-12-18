import { Select as SelectPrimitive } from "@base-ui/react/select";
import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowUp01Icon from "@hugeicons/core-free-icons/ArrowUp01Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useContext } from "react";
import type { ComponentProps } from "react";

import { SpaciousSelect } from "@/components/ui/select-content";
import { cn } from "@/lib/utils";

export { SelectContent } from "@/components/ui/select-content";

function Select<Value, Multiple extends boolean | undefined = false>({
    variant = "default",
    ...props
}: SelectPrimitive.Root.Props<Value, Multiple> & { variant?: "default" | "spacious" }) {
    return (
        <SpaciousSelect.Provider value={variant === "spacious"}>
            <SelectPrimitive.Root {...props} />
        </SpaciousSelect.Provider>
    );
}

function SelectGroup({ className, ...props }: SelectPrimitive.Group.Props) {
    return (
        <SelectPrimitive.Group
            data-slot="select-group"
            className={cn(useContext(SpaciousSelect) ? "flex flex-col" : "scroll-my-1 p-1", className)}
            {...props}
        />
    );
}

function SelectValue({ className, ...props }: SelectPrimitive.Value.Props) {
    return (
        <SelectPrimitive.Value
            data-slot="select-value"
            className={cn("flex min-w-0 flex-1 items-center gap-2 text-left", className)}
            {...props}
        />
    );
}

function SelectTrigger({
    className,
    size = "default",
    children,
    ...props
}: SelectPrimitive.Trigger.Props & {
    size?: "sm" | "default";
}) {
    const spacious = useContext(SpaciousSelect);
    return (
        <SelectPrimitive.Trigger
            data-slot="select-trigger"
            data-size={size}
            className={cn(
                spacious
                    ? "border-app-rule bg-app-input text-app-body text-app-ink focus-visible:border-app-tint focus-visible:ring-app-tint/22 dark:focus-visible:ring-app-tint/22 aria-invalid:border-app-warn h-app-control rounded-app-sm data-popup-open:border-app-strong flex w-fit min-w-0 cursor-pointer items-center gap-2 border px-3 text-left shadow-(--shadow-app-panel) transition-[border-color,box-shadow,background-color] duration-(--duration-app-press) ease-(--ease-app-dissolve) outline-none focus-visible:ring-3 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0"
                    : "border-app-rule bg-app-input text-app-body text-app-ink placeholder:text-app-muted focus-visible:border-app-tint focus-visible:ring-app-tint/22 aria-invalid:border-app-warn rounded-app-sm data-placeholder:text-app-muted data-[size=default]:h-app-control data-[size=sm]:h-app-control-sm flex w-full min-w-0 items-center justify-between gap-2 border px-3 shadow-(--shadow-app-panel) outline-none select-none focus-visible:ring-3 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
                className
            )}
            {...props}
        >
            {children}
            {!spacious && (
                <SelectPrimitive.Icon
                    render={
                        <HugeiconsIcon
                            icon={ArrowDown01Icon}
                            strokeWidth={1.6}
                            className="text-app-muted pointer-events-none size-4"
                        />
                    }
                />
            )}
        </SelectPrimitive.Trigger>
    );
}

function SelectIcon({ className, children, ...props }: SelectPrimitive.Icon.Props) {
    return (
        <SelectPrimitive.Icon
            data-slot="select-icon"
            className={cn("text-app-muted flex shrink-0 items-center", className)}
            {...props}
        >
            {children ?? <HugeiconsIcon icon={ArrowDown01Icon} size={16} />}
        </SelectPrimitive.Icon>
    );
}

function SelectLabel({ className, ...props }: SelectPrimitive.GroupLabel.Props) {
    return (
        <SelectPrimitive.GroupLabel
            data-slot="select-label"
            className={cn("text-app-caption text-app-muted px-2 py-1.5 font-medium", className)}
            {...props}
        />
    );
}

function SelectItem({ className, children, ...props }: SelectPrimitive.Item.Props) {
    const spacious = useContext(SpaciousSelect);
    return (
        <SelectPrimitive.Item
            data-slot="select-item"
            className={cn(
                spacious
                    ? "data-disabled:text-app-muted data-highlighted:bg-app-highlight data-highlighted:text-app-ink rounded-app-sm text-app-body flex min-h-9 cursor-default items-center gap-2 px-3 py-1.5 outline-none select-none data-disabled:pointer-events-none"
                    : "text-app-body focus:bg-app-highlight focus:text-app-ink not-data-[variant=destructive]:focus:**:text-app-ink rounded-app-sm relative flex w-full cursor-default items-center gap-2 py-1 pr-8 pl-2 outline-hidden select-none data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
                className
            )}
            {...props}
        >
            <SelectPrimitive.ItemText
                className={spacious ? "min-w-0 flex-1 wrap-anywhere" : "flex flex-1 shrink-0 gap-2 whitespace-nowrap"}
            >
                {children}
            </SelectPrimitive.ItemText>
            <SelectPrimitive.ItemIndicator
                className={
                    spacious
                        ? "text-app-ink ms-auto flex shrink-0 items-center"
                        : "text-app-tint pointer-events-none absolute right-2 flex size-4 items-center justify-center"
                }
            >
                <HugeiconsIcon icon={Tick02Icon} strokeWidth={2} size={16} className="pointer-events-none" />
            </SelectPrimitive.ItemIndicator>
        </SelectPrimitive.Item>
    );
}

function SelectSeparator({ className, ...props }: SelectPrimitive.Separator.Props) {
    return (
        <SelectPrimitive.Separator
            data-slot="select-separator"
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

function SelectScrollUpButton({ className, ...props }: ComponentProps<typeof SelectPrimitive.ScrollUpArrow>) {
    return (
        <SelectPrimitive.ScrollUpArrow
            data-slot="select-scroll-up-button"
            className={cn(
                "bg-app-float text-app-muted top-0 z-10 flex w-full cursor-default items-center justify-center py-1 [&_svg:not([class*='size-'])]:size-4",
                className
            )}
            {...props}
        >
            <HugeiconsIcon icon={ArrowUp01Icon} strokeWidth={2} />
        </SelectPrimitive.ScrollUpArrow>
    );
}

function SelectScrollDownButton({ className, ...props }: ComponentProps<typeof SelectPrimitive.ScrollDownArrow>) {
    return (
        <SelectPrimitive.ScrollDownArrow
            data-slot="select-scroll-down-button"
            className={cn(
                "bg-app-float text-app-muted bottom-0 z-10 flex w-full cursor-default items-center justify-center py-1 [&_svg:not([class*='size-'])]:size-4",
                className
            )}
            {...props}
        >
            <HugeiconsIcon icon={ArrowDown01Icon} strokeWidth={2} />
        </SelectPrimitive.ScrollDownArrow>
    );
}

export {
    Select,
    SelectGroup,
    SelectIcon,
    SelectItem,
    SelectLabel,
    SelectScrollDownButton,
    SelectScrollUpButton,
    SelectSeparator,
    SelectTrigger,
    SelectValue,
};
