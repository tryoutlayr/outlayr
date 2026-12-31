import { PopoverContent as PopoverPopup, PopoverTitle as PopoverHeading } from "@ui-sdk/react/popover";
import type * as React from "react";

import { OverlayHotkeys } from "@/components/ui/overlay-hotkeys";
import { popupContainer, popupEdge } from "@/components/ui/popup-container";
import { popupMotion, POPUP_MOTION } from "@/components/ui/popup-motion";
import { cn } from "@/lib/utils";

export type PopoverAnchor = React.ComponentProps<typeof PopoverPopup>["anchor"];

function PopoverContent({
    className,
    instant = false,
    children,
    ...props
}: Omit<React.ComponentProps<typeof PopoverPopup>, "children"> & { children?: React.ReactNode; instant?: boolean }) {
    return (
        <PopoverPopup
            ref={popupMotion}
            collisionPadding={popupEdge}
            container={popupContainer}
            className={cn(
                "app-shell app-glass ph-no-capture text-app-ink text-app-body flex max-h-(--room-height) w-72 origin-(--transform-origin) flex-col gap-2.5 p-2.5 outline-hidden",
                !instant && POPUP_MOTION,
                className
            )}
            {...props}
        >
            <OverlayHotkeys>{children}</OverlayHotkeys>
        </PopoverPopup>
    );
}

function PopoverTitle({ className, ...props }: React.ComponentProps<typeof PopoverHeading>) {
    return <PopoverHeading className={cn("font-medium", className)} {...props} />;
}

export { Popover, PopoverTrigger } from "@ui-sdk/react/popover";
export { PopoverContent, PopoverTitle };
