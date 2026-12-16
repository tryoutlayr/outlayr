import { Popover as PopoverPrimitive } from "@base-ui/react/popover";

import { OverlayHotkeys } from "@/components/ui/overlay-hotkeys";
import { cn } from "@/lib/utils";

import { POPUP_MOTION } from "./popup-motion";

export type PopoverAnchor = PopoverPrimitive.Positioner.Props["anchor"];

function Popover({ ...props }: PopoverPrimitive.Root.Props) {
    return <PopoverPrimitive.Root data-slot="popover" {...props} />;
}

function PopoverTrigger({ ...props }: PopoverPrimitive.Trigger.Props) {
    return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />;
}

function PopoverContent({
    className,
    align = "center",
    alignOffset = 0,
    side = "bottom",
    sideOffset = 4,
    anchor,
    collisionPadding,
    children,
    ...props
}: PopoverPrimitive.Popup.Props &
    Pick<
        PopoverPrimitive.Positioner.Props,
        "align" | "alignOffset" | "side" | "sideOffset" | "anchor" | "collisionPadding"
    >) {
    return (
        <PopoverPrimitive.Portal>
            <PopoverPrimitive.Positioner
                align={align}
                alignOffset={alignOffset}
                anchor={anchor}
                collisionPadding={collisionPadding}
                side={side}
                sideOffset={sideOffset}
                className="isolate z-50"
            >
                <PopoverPrimitive.Popup
                    data-slot="popover-content"
                    className={cn(
                        "app-shell ph-no-capture bg-app-float text-app-ink border-app-strong rounded-app-lg text-app-body z-50 flex max-h-(--available-height) w-72 origin-(--transform-origin) flex-col gap-2.5 border p-2.5 shadow-(--shadow-app-popover) outline-hidden",
                        POPUP_MOTION,
                        className
                    )}
                    {...props}
                >
                    <OverlayHotkeys>{children}</OverlayHotkeys>
                </PopoverPrimitive.Popup>
            </PopoverPrimitive.Positioner>
        </PopoverPrimitive.Portal>
    );
}

function PopoverTitle({ className, ...props }: PopoverPrimitive.Title.Props) {
    return <PopoverPrimitive.Title data-slot="popover-title" className={cn("font-medium", className)} {...props} />;
}

export { Popover, PopoverContent, PopoverTitle, PopoverTrigger };
