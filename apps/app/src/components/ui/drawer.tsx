import {
    DrawerBackdrop,
    DrawerContent as DrawerContentPart,
    DrawerDescription as DrawerDescriptionPart,
    Drawer as DrawerRoot,
    DrawerTitle as DrawerTitlePart,
} from "@ui-sdk/react/drawer";
import type { DrawerProps } from "@ui-sdk/react/drawer";
import * as React from "react";

import { GlassBackdrop } from "@/components/ui/glass";
import { popupContainer } from "@/components/ui/popup-container";
import { cn } from "@/lib/utils";

import { returnRefusedSwipe } from "./refused-swipe";
import { useSurfaceFocus } from "./surface-focus";

/** A kit part that takes our classes, so its class name and children are plain values. */
type Part<Component extends React.ElementType> = Omit<React.ComponentProps<Component>, "children" | "className"> & {
    children?: React.ReactNode;
    className?: string;
};

const SwipeHandleContext = React.createContext(false);

/** The spring that lands when the 300ms curve this drawer always had did. */
const PHYSICS = { response: 0.18 };

/** In the body, like every dialog: outside the page's forms and the row that opened it. */
function Drawer({ onOpenChange, showSwipeHandle = false, ...props }: DrawerProps & { showSwipeHandle?: boolean }) {
    return (
        <SwipeHandleContext value={showSwipeHandle}>
            <DrawerRoot
                container={popupContainer}
                onOpenChange={returnRefusedSwipe(onOpenChange)}
                physics={PHYSICS}
                {...props}
            />
        </SwipeHandleContext>
    );
}

function DrawerSwipeHandle() {
    return (
        <div
            aria-hidden="true"
            className="after:bg-app-edge relative z-10 flex h-3 w-full shrink-0 cursor-grab items-end justify-center after:block after:h-1 after:w-24 after:shrink-0 after:rounded-full active:cursor-grabbing"
            data-slot="drawer-swipe-handle"
        />
    );
}

function DrawerContent({
    className,
    children,
    finalFocus,
    initialFocus,
    role,
    ...props
}: Part<typeof DrawerContentPart>) {
    const showSwipeHandle = React.use(SwipeHandleContext);
    // Focus starts on the drawer, not its first control, which would take Enter and Space.
    const focus = useSurfaceFocus({ fallback: "content", finalFocus, initialFocus });
    return (
        <>
            {/* A drawer opened from inside a dialog adds no second dim over the one below it. */}
            <DrawerBackdrop className="bg-[color-mix(in_srgb,var(--color-app-scrim)_20%,transparent)] data-nested:hidden" />
            <DrawerContentPart
                className={cn(
                    // The strip under the bottom edge covers the gap a pull past the top opens.
                    "app-shell group/drawer bg-popover text-popover-foreground after:bg-popover relative flex max-h-[calc(100dvh-6rem)] min-h-0 flex-col text-sm outline-none select-none after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:h-12 data-[side=bottom]:rounded-t-xl data-[side=bottom]:border-t",
                    // The kit lifts a drawer above the on-screen keyboard, so it has to fit in the room left there.
                    "in-data-keyboard:max-h-[calc(var(--available-height)-max(0.75rem,env(safe-area-inset-top)))]!",
                    className
                )}
                {...focus.part}
                // The kit keeps its own role over a passed one and yields only to the element it renders.
                render={<div role={role} {...focus.surface} />}
                {...props}
            >
                <GlassBackdrop />
                {showSwipeHandle ? <DrawerSwipeHandle /> : null}
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[inherit] select-text group-data-dragging/drawer:select-none">
                    {children}
                </div>
            </DrawerContentPart>
        </>
    );
}

function DrawerHeader({ className, ...props }: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="drawer-header"
            className={cn("flex shrink-0 flex-col gap-0.5 p-4 pb-0 text-center md:gap-0.5 md:text-left", className)}
            {...props}
        />
    );
}

function DrawerTitle({ className, ...props }: Part<typeof DrawerTitlePart>) {
    return <DrawerTitlePart className={cn("text-foreground text-base font-medium", className)} {...props} />;
}

function DrawerDescription({ className, ...props }: Part<typeof DrawerDescriptionPart>) {
    return <DrawerDescriptionPart className={cn("text-muted-foreground text-sm text-balance", className)} {...props} />;
}

export { DrawerClose, DrawerTrigger } from "@ui-sdk/react/drawer";
export { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle };
