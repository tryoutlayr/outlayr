import { Select as BaseSelect } from "@base-ui/react/select";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

type SelectContentProps = ComponentProps<typeof BaseSelect.Popup> &
    Pick<
        ComponentProps<typeof BaseSelect.Positioner>,
        "align" | "alignItemWithTrigger" | "alignOffset" | "side" | "sideOffset"
    > & {
        container?: ComponentProps<typeof BaseSelect.Portal>["container"];
    };

/** The list opens below the trigger on the float surface, never over it. */
export function SelectContent({
    className,
    align = "start",
    alignItemWithTrigger = false,
    alignOffset = 0,
    children,
    container,
    side = "bottom",
    sideOffset = 6,
    ...props
}: SelectContentProps) {
    return (
        <BaseSelect.Portal container={container}>
            <BaseSelect.Positioner
                align={align}
                alignItemWithTrigger={alignItemWithTrigger}
                alignOffset={alignOffset}
                className="z-60 outline-none"
                side={side}
                sideOffset={sideOffset}
            >
                <BaseSelect.Popup
                    className={cn(
                        "app-shell app-list ph-no-capture bg-app-float border-app-strong rounded-app-lg text-app-body text-app-ink max-h-(--available-height) max-w-[min(20rem,var(--available-width))] min-w-[min(var(--anchor-width),var(--available-width))] origin-(--transform-origin) overflow-hidden border shadow-(--shadow-app-popover) transition-none outline-none",
                        className
                    )}
                    data-slot="select-content"
                    {...props}
                >
                    <BaseSelect.List className="max-h-(--available-height) scroll-py-1 overflow-y-auto p-1">
                        {children}
                    </BaseSelect.List>
                </BaseSelect.Popup>
            </BaseSelect.Positioner>
        </BaseSelect.Portal>
    );
}
