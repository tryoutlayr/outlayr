import { Select as BaseSelect } from "@base-ui/react/select";
import { createContext, useContext } from "react";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

export const SpaciousSelect = createContext(false);

type SelectContentProps = ComponentProps<typeof BaseSelect.Popup> &
    Pick<
        ComponentProps<typeof BaseSelect.Positioner>,
        "align" | "alignItemWithTrigger" | "alignOffset" | "collisionPadding" | "side" | "sideOffset"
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
    collisionPadding,
    side = "bottom",
    sideOffset,
    ...props
}: SelectContentProps) {
    const spacious = useContext(SpaciousSelect);
    return (
        <BaseSelect.Portal container={container}>
            <BaseSelect.Positioner
                align={align}
                alignItemWithTrigger={alignItemWithTrigger}
                alignOffset={alignOffset}
                className={cn("z-60 outline-none", spacious && "isolate")}
                collisionPadding={collisionPadding ?? (spacious ? 16 : undefined)}
                side={side}
                sideOffset={sideOffset ?? (spacious ? 5 : 6)}
            >
                <BaseSelect.Popup
                    className={cn(
                        spacious
                            ? "app-shell ph-no-capture bg-app-float text-app-body text-app-ink border-app-rule rounded-app-md max-h-(--available-height) w-(--anchor-width) min-w-40 origin-top overflow-hidden border p-[5px] shadow-(--shadow-app-popover) outline-hidden transition-[opacity,transform] duration-(--duration-app-press) ease-(--ease-app-dissolve) data-ending-style:translate-y-[-4px] data-ending-style:scale-[.98] data-ending-style:opacity-0 data-ending-style:duration-(--duration-app-press) data-ending-style:ease-(--ease-app-exit) data-starting-style:translate-y-[-4px] data-starting-style:scale-[.98] data-starting-style:opacity-0"
                            : "app-shell app-list ph-no-capture bg-app-float border-app-strong rounded-app-lg text-app-body text-app-ink max-h-(--available-height) max-w-[min(20rem,var(--available-width))] min-w-[min(var(--anchor-width),var(--available-width))] origin-(--transform-origin) overflow-hidden border shadow-(--shadow-app-popover) transition-none outline-none",
                        className
                    )}
                    data-slot="select-content"
                    {...props}
                >
                    <BaseSelect.List
                        data-slot="select-list"
                        className={
                            spacious
                                ? "max-h-[calc(var(--available-height)-12px)] scroll-py-1 overflow-y-auto overscroll-contain"
                                : "max-h-(--available-height) scroll-py-1 overflow-y-auto p-1"
                        }
                    >
                        {children}
                    </BaseSelect.List>
                </BaseSelect.Popup>
            </BaseSelect.Positioner>
        </BaseSelect.Portal>
    );
}
