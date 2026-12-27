import { Dialog as SheetPrimitive } from "@base-ui/react/dialog";
import * as React from "react";

import { GlassBackdrop } from "@/components/ui/glass";
import { OverlayHotkeys } from "@/components/ui/overlay-hotkeys";
import { cn } from "@/lib/utils";

function Sheet({ ...props }: SheetPrimitive.Root.Props) {
    return <SheetPrimitive.Root data-slot="sheet" {...props} />;
}

function SheetPortal({ ...props }: SheetPrimitive.Portal.Props) {
    return <SheetPrimitive.Portal data-slot="sheet-portal" {...props} />;
}

function SheetOverlay({ className, ...props }: SheetPrimitive.Backdrop.Props) {
    return (
        <SheetPrimitive.Backdrop
            data-slot="sheet-overlay"
            className={cn(
                "fixed inset-0 z-50 bg-[color-mix(in_srgb,var(--color-app-scrim)_20%,transparent)] transition-opacity duration-(--duration-app-press) data-ending-style:opacity-0 data-starting-style:opacity-0",
                className
            )}
            {...props}
        />
    );
}

function SheetContent({
    className,
    children,
    side = "left",
    ...props
}: SheetPrimitive.Popup.Props & { side?: "left" | "right" }) {
    return (
        <SheetPortal>
            <SheetOverlay />
            <SheetPrimitive.Popup
                data-slot="sheet-content"
                data-side={side}
                className={cn(
                    "app-shell ph-no-capture bg-app-float text-app-ink border-app-rule text-app-body fixed inset-y-0 z-50 flex h-full w-3/4 flex-col gap-4 bg-clip-padding shadow-(--shadow-app-sheet) transition duration-(--duration-app-press) ease-(--ease-app-dissolve) data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none",
                    side === "left"
                        ? "left-0 border-r data-ending-style:translate-x-[-2.5rem] data-starting-style:translate-x-[-2.5rem]"
                        : "right-0 border-l data-ending-style:translate-x-[2.5rem] data-starting-style:translate-x-[2.5rem]",
                    className
                )}
                {...props}
            >
                <GlassBackdrop />
                <OverlayHotkeys>{children}</OverlayHotkeys>
            </SheetPrimitive.Popup>
        </SheetPortal>
    );
}

function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
    return <div data-slot="sheet-header" className={cn("flex flex-col gap-0.5 p-4", className)} {...props} />;
}

function SheetTitle({ className, ...props }: SheetPrimitive.Title.Props) {
    return (
        <SheetPrimitive.Title
            data-slot="sheet-title"
            className={cn("text-app-title text-foreground font-medium", className)}
            {...props}
        />
    );
}

function SheetDescription({ className, ...props }: SheetPrimitive.Description.Props) {
    return (
        <SheetPrimitive.Description
            data-slot="sheet-description"
            className={cn("text-muted-foreground text-app-body", className)}
            {...props}
        />
    );
}

export { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription };
