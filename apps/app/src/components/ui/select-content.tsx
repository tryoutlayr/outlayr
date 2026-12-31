import { SelectContent as SelectPopup, SelectList } from "@ui-sdk/react/select";
import { createContext, useContext } from "react";
import type { ComponentProps, ReactNode } from "react";

import { GlassBackdrop } from "@/components/ui/glass";
import { restHighlight } from "@/components/ui/list-highlight";
import { popupContainer, popupEdge } from "@/components/ui/popup-container";
import { highlightList } from "@/components/ui/popup-motion";
import { cn } from "@/lib/utils";

export const SpaciousSelect = createContext(false);

/** The list opens below the trigger on the float surface, never over it. */
export function SelectContent({
    className,
    children,
    collisionPadding,
    sideOffset,
    ...props
}: Omit<ComponentProps<typeof SelectPopup>, "children"> & { children?: ReactNode }) {
    const spacious = useContext(SpaciousSelect);
    return (
        <SelectPopup
            className={cn(
                spacious
                    ? "app-shell ph-no-capture bg-app-float text-app-body text-app-ink border-app-rule rounded-app-md max-h-(--room-height) w-(--anchor-width) min-w-40 overflow-hidden border p-[5px] shadow-(--shadow-app-popover) outline-hidden transition-none"
                    : "app-shell app-list ph-no-capture bg-app-float border-app-strong rounded-app-lg text-app-body text-app-ink max-h-(--room-height) max-w-[min(20rem,var(--room-width))] min-w-[min(var(--anchor-width),var(--room-width))] origin-(--transform-origin) overflow-hidden border shadow-(--shadow-app-popover) transition-none outline-none",
                className
            )}
            collisionPadding={collisionPadding ?? (spacious ? 16 : popupEdge)}
            container={popupContainer}
            sideOffset={sideOffset ?? (spacious ? 5 : 6)}
            {...props}
        >
            <GlassBackdrop />
            <SelectList
                onPointerLeave={(event) => restHighlight(event)}
                ref={highlightList}
                className={
                    spacious
                        ? "max-h-[calc(var(--room-height)-12px)] scroll-py-1 overflow-y-auto overscroll-contain"
                        : "max-h-[min(18rem,var(--room-height))] scroll-py-1 overflow-y-auto p-1"
                }
            >
                {children}
            </SelectList>
        </SelectPopup>
    );
}
