import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import {
    Menu,
    MenuCheckboxItem,
    MenuContent,
    MenuGroupLabel,
    MenuItem,
    MenuItemIndicator,
    MenuRadioItem,
    MenuSeparator,
} from "@ui-sdk/react/menu";
import type * as React from "react";

import { GlassBackdrop } from "@/components/ui/glass";
import { OverlayHotkeys } from "@/components/ui/overlay-hotkeys";
import { ignoreWindowBlur, popupContainer, popupEdge } from "@/components/ui/popup-container";
import { POPUP_MOTION, menuMotion } from "@/components/ui/popup-motion";
import { cn } from "@/lib/utils";

const ITEM =
    "data-highlighted:bg-app-highlight data-highlighted:text-app-ink rounded-app-sm text-app-label relative flex min-h-8.5 cursor-default items-center gap-3 px-2 py-1.5 outline-hidden select-none data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4";

/** Modal, as these menus were before the kit: the page behind neither scrolls nor takes the pointer. */
function DropdownMenu({ modal = true, onOpenChange, ...props }: React.ComponentProps<typeof Menu>) {
    return <Menu modal={modal} onOpenChange={ignoreWindowBlur(onOpenChange)} {...props} />;
}

function DropdownMenuContent({
    className,
    children,
    ...props
}: Omit<React.ComponentProps<typeof MenuContent>, "children"> & { children?: React.ReactNode }) {
    return (
        <MenuContent
            ref={menuMotion}
            collisionPadding={popupEdge}
            container={popupContainer}
            className={cn(
                "app-shell ph-no-capture bg-app-float text-app-ink border-app-strong rounded-app-lg text-app-body max-h-(--room-height) w-(--anchor-width) min-w-32 overflow-x-hidden overflow-y-auto border p-1 shadow-(--shadow-app-popover) outline-hidden",
                POPUP_MOTION,
                className
            )}
            {...props}
        >
            <GlassBackdrop />
            <OverlayHotkeys>{children}</OverlayHotkeys>
        </MenuContent>
    );
}

function DropdownMenuLabel({
    className,
    inset,
    ...props
}: React.ComponentProps<typeof MenuGroupLabel> & { inset?: boolean }) {
    return (
        <MenuGroupLabel
            data-inset={inset}
            className={cn(
                "text-muted-foreground text-app-caption px-2 pt-2 pb-1 font-medium data-inset:pl-7",
                className
            )}
            {...props}
        />
    );
}

function DropdownMenuItem({
    className,
    inset,
    variant = "default",
    ...props
}: React.ComponentProps<typeof MenuItem> & { inset?: boolean; variant?: "default" | "destructive" }) {
    return (
        <MenuItem
            data-inset={inset}
            data-variant={variant}
            className={cn(
                ITEM,
                "data-[variant=destructive]:text-app-spend data-[variant=destructive]:data-highlighted:bg-app-highlight-spend data-inset:pl-7",
                className
            )}
            {...props}
        />
    );
}

/** A setting the row switches on and off. The row draws its own control, so no check is added. */
function DropdownMenuCheckboxItem({ className, ...props }: React.ComponentProps<typeof MenuCheckboxItem>) {
    return <MenuCheckboxItem className={cn(ITEM, className)} {...props} />;
}

function DropdownMenuRadioItem({
    className,
    children,
    ...props
}: Omit<React.ComponentProps<typeof MenuRadioItem>, "children"> & { children?: React.ReactNode }) {
    return (
        <MenuRadioItem className={cn(ITEM, className)} {...props}>
            {children}
            <MenuItemIndicator className="text-app-tint ms-auto flex items-center">
                <HugeiconsIcon className="size-3.5" icon={Tick02Icon} strokeWidth={2} />
            </MenuItemIndicator>
        </MenuRadioItem>
    );
}

function DropdownMenuSeparator({ className, ...props }: React.ComponentProps<typeof MenuSeparator>) {
    return <MenuSeparator className={cn("bg-border -mx-1 my-1 h-px", className)} {...props} />;
}

export {
    MenuGroup as DropdownMenuGroup,
    MenuRadioGroup as DropdownMenuRadioGroup,
    MenuTrigger as DropdownMenuTrigger,
} from "@ui-sdk/react/menu";
export {
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
};
