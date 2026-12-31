import {
    Menu as MenuRoot,
    MenuContent as MenuPopup,
    MenuItem as MenuRow,
    MenuSeparator as MenuRule,
} from "@ui-sdk/react/menu";
import type * as React from "react";

import { GlassBackdrop } from "@/components/ui/glass";
import { ignoreWindowBlur, popupContainer, popupEdge } from "@/components/ui/popup-container";
import { menuMotion, POPUP_MOTION } from "@/components/ui/popup-motion";
import { cn } from "@/lib/utils";

import { OverlayHotkeys } from "./overlay-hotkeys";

export interface MenuHeader {
    name: React.ReactNode;
    meta?: React.ReactNode;
    amount?: React.ReactNode;
}

/** Modal, as these menus were before the kit: the page behind neither scrolls nor takes the pointer. */
function Menu({ modal = true, onOpenChange, ...props }: React.ComponentProps<typeof MenuRoot>) {
    return (
        <MenuRoot
            modal={modal}
            onOpenChange={ignoreWindowBlur((open, details) => {
                onOpenChange?.(open, details);
                if (modal && !open && !details.canceled && details.reason === "outside-press") {
                    returnFocus();
                }
            })}
            {...props}
        />
    );
}

/**
 * The kit leaves focus to whatever focusable thing an outside press hit, even when a modal menu kept that press for
 * itself. Our `main` takes focus for the skip link, so every such press left it on the body.
 */
function returnFocus() {
    const name = document.activeElement?.closest("[role=menu]")?.getAttribute("aria-labelledby");
    const trigger = name ? document.querySelector<HTMLElement>(`#${CSS.escape(name)}`) : null;
    // After the close, which lifts `inert` from the page.
    setTimeout(() => trigger?.focus({ preventScroll: true }), 0);
}

function MenuContent({
    className,
    header,
    children,
    sideOffset = 6,
    ...props
}: Omit<React.ComponentProps<typeof MenuPopup>, "children"> & { children?: React.ReactNode; header?: MenuHeader }) {
    return (
        <MenuPopup
            ref={menuMotion}
            collisionPadding={popupEdge}
            container={popupContainer}
            className={cn(
                "app-shell ph-no-capture bg-app-float border-app-strong rounded-app-lg text-app-body text-app-ink max-h-(--room-height) w-62 max-w-[calc(100vw-1rem)] min-w-48 overflow-y-auto border p-1 shadow-(--shadow-app-popover) outline-none",
                POPUP_MOTION,
                className
            )}
            sideOffset={sideOffset}
            {...props}
        >
            <GlassBackdrop />
            {header ? (
                <>
                    <div className="flex items-start gap-2.5 px-2 pt-1.5 pb-2.5">
                        <div className="min-w-0 flex-1">
                            <div className="text-app-body font-medium wrap-anywhere">{header.name}</div>
                            {header.meta ? (
                                <div className="text-app-caption text-app-muted wrap-anywhere">{header.meta}</div>
                            ) : null}
                        </div>
                        {header.amount ? (
                            <span className="text-app-body ms-auto min-w-0 text-right font-mono font-medium wrap-anywhere tabular-nums">
                                {header.amount}
                            </span>
                        ) : null}
                    </div>
                    <MenuSeparator />
                </>
            ) : null}
            <OverlayHotkeys>{children}</OverlayHotkeys>
        </MenuPopup>
    );
}

function MenuItem({
    className,
    variant = "default",
    ...props
}: React.ComponentProps<typeof MenuRow> & { variant?: "default" | "destructive" }) {
    return (
        <MenuRow
            data-variant={variant}
            className={cn(
                "min-h-app-control rounded-app-sm text-app-label data-highlighted:bg-app-highlight data-highlighted:text-app-ink data-disabled:text-app-muted [&>svg:first-child]:text-muted-foreground flex cursor-default items-center gap-3 px-2 py-2 wrap-anywhere outline-none select-none data-disabled:pointer-events-none data-disabled:items-start data-disabled:py-1.5 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*=size-])]:size-4 data-disabled:[&>svg:first-child]:mt-0.5 data-disabled:[&>svg:first-child]:opacity-60 data-highlighted:[&>svg:first-child]:text-current",
                variant === "destructive" &&
                    "text-app-spend data-highlighted:bg-app-highlight-spend data-highlighted:text-app-spend [&>svg:first-child]:text-app-spend",
                className
            )}
            {...props}
        />
    );
}

function MenuSeparator({ className, ...props }: React.ComponentProps<typeof MenuRule>) {
    return <MenuRule className={cn("bg-app-rule -mx-1 my-1 h-px", className)} {...props} />;
}

export { MenuTrigger } from "@ui-sdk/react/menu";
export { Menu, MenuContent, MenuItem, MenuSeparator };
