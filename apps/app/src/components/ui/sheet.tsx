import {
    DialogBackdrop,
    DialogClose,
    DialogContent as DialogContentPart,
    DialogDescription,
    Dialog as DialogRoot,
    DialogTitle,
    DialogTrigger,
} from "@ui-sdk/react/dialog";
import type { DialogProps } from "@ui-sdk/react/dialog";
import {
    DrawerBackdrop,
    DrawerClose,
    DrawerContent as DrawerContentPart,
    DrawerDescription,
    Drawer as DrawerRoot,
    DrawerTitle,
    DrawerTrigger,
} from "@ui-sdk/react/drawer";
import type { DrawerProps } from "@ui-sdk/react/drawer";
import {
    ScrollArea,
    ScrollAreaContent,
    ScrollAreaScrollbar,
    ScrollAreaThumb,
    ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import * as React from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { GlassBackdrop } from "@/components/ui/glass";
import { OverlayHotkeys } from "@/components/ui/overlay-hotkeys";
import { popupContainer } from "@/components/ui/popup-container";
import { cn } from "@/lib/utils";

import { returnRefusedSwipe } from "./refused-swipe";
import { useSurfaceFocus } from "./surface-focus";
import "./close-press";

/** A kit part that takes our classes, so its class name and children are plain values. */
type Part<Component extends React.ElementType> = Omit<React.ComponentProps<Component>, "children" | "className"> & {
    children?: ReactNode;
    className?: string;
};

type DragSide = "bottom" | "right";

/** The edge a dragged sheet comes from, or null inside a panel. */
const SideContext = React.createContext<DragSide | null>(null);

/** The spring that lands when the 450ms curve a dragged sheet always had did. */
const PHYSICS = { response: 0.28 };

type SheetProps = (DialogProps & { side?: never }) | (Omit<DrawerProps, "side"> & { side: DragSide });

/**
 * One sheet, two ways to move. With `side` it floats clear of the screen's edges, slides in from that one and
 * leaves with a drag: the kit's Drawer. Without it, it is a panel that fades in at the edge its content names:
 * the kit's Dialog.
 */
function Sheet(props: SheetProps) {
    if (props.side === undefined) {
        return (
            // A panel inside a dragged sheet is still a panel.
            <SideContext value={null}>
                <DialogRoot container={popupContainer} {...props} />
            </SideContext>
        );
    }
    return (
        <SideContext value={props.side}>
            <DrawerRoot
                container={popupContainer}
                physics={PHYSICS}
                {...props}
                onOpenChange={returnRefusedSwipe(props.onOpenChange)}
            />
        </SideContext>
    );
}

const PANEL =
    "app-shell ph-no-capture bg-app-float text-app-ink border-app-rule text-app-body fixed inset-y-0 flex h-full w-3/4 flex-col gap-4 bg-clip-padding shadow-(--shadow-app-sheet) transition duration-(--duration-app-press) ease-(--ease-app-dissolve) data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none";

const PANEL_SIDES = {
    left: "left-0 border-r data-ending-style:translate-x-[-2.5rem] data-starting-style:translate-x-[-2.5rem]",
    right: "right-0 border-l data-ending-style:translate-x-[2.5rem] data-starting-style:translate-x-[2.5rem]",
};

// The kit measures how far a sheet travels from this element, so the gaps around the sheet are its padding.
// It takes no presses itself: one in a gap falls to the page behind, and closes the sheet.
const FRAMES: Record<DragSide, string> = {
    bottom: "app-sheet-phone max-h-(--available-height) flex-col items-center pt-[max(12px,env(safe-area-inset-top))] pr-[max(8px,env(safe-area-inset-right))] pb-[calc(max(8px,env(safe-area-inset-bottom),var(--keyboard-inset,0px))-var(--keyboard-inset,0px))] pl-[max(8px,env(safe-area-inset-left))] [--sheet-gap:8px]",
    right: "p-(--sheet-gap) [--sheet-gap:16px]",
};

const SURFACES: Record<DragSide, string> = {
    bottom: "w-full max-w-[32rem]",
    // The rules tester asks for a wider surface.
    right: "w-[29rem] max-w-[calc(100vw-2*var(--sheet-gap))]",
};

// The two kits' parts differ in the state they hand a style or render function, so a sheet takes neither.
type SheetContentProps = Omit<Part<typeof DrawerContentPart>, "render" | "style"> & {
    showCloseButton?: boolean;
    showGrabber?: boolean;
    /** The edge of a panel. A dragged sheet takes its side from the root. */
    side?: keyof typeof PANEL_SIDES;
    /** How tall a bottom sheet stands: as tall as what it holds, or the whole screen. */
    size?: "auto" | "full";
};

/** Portaled outside the shell, so it carries the shell's tokens itself. */
function SheetContent({
    children,
    className,
    finalFocus,
    initialFocus,
    showCloseButton = true,
    showGrabber = true,
    side = "left",
    size = "auto",
    ...props
}: SheetContentProps) {
    const dragSide = React.use(SideContext);
    const { close } = useIntlayer("dashboard-shell");
    // A dragged sheet starts focus on itself, not its first control, which would take Enter and Space.
    const focus = useSurfaceFocus({
        fallback: dragSide === null ? undefined : "content",
        finalFocus,
        initialFocus,
    });
    if (dragSide === null) {
        return (
            <>
                {/* A sheet opened from inside a dialog adds no second dim over the one below it. */}
                <DialogBackdrop className="bg-[color-mix(in_srgb,var(--color-app-scrim)_20%,transparent)] transition-opacity duration-(--duration-app-press) data-ending-style:opacity-0 data-nested:hidden data-starting-style:opacity-0" />
                <DialogContentPart
                    className={cn(PANEL, PANEL_SIDES[side], className)}
                    data-side={side}
                    {...focus.part}
                    render={<div {...focus.surface} />}
                    {...props}
                >
                    <GlassBackdrop />
                    <OverlayHotkeys>{children}</OverlayHotkeys>
                </DialogContentPart>
            </>
        );
    }
    return (
        <>
            {/* The kit fades it with the sheet, so the dim is in its color. */}
            <DrawerBackdrop className="bg-[color-mix(in_srgb,var(--color-app-scrim)_calc(var(--opacity-app-sheet-dim)*100%),transparent)] data-nested:hidden" />
            <DrawerContentPart
                className={cn(
                    "app-shell ph-no-capture pointer-events-none! flex outline-none",
                    FRAMES[dragSide],
                    size === "full" && "data-[side=bottom]:h-(--available-height)"
                )}
                {...focus.part}
                render={<div {...focus.surface} />}
                {...props}
            >
                <div
                    className={cn(
                        // The glass sits behind its host's text only on an `app-shell`.
                        "app-shell app-sheet bg-app-bg text-popover-foreground rounded-app-2xl pointer-events-auto relative flex min-h-0 flex-col overflow-hidden shadow-(--shadow-app-sheet)",
                        SURFACES[dragSide],
                        size === "full" && "flex-1",
                        className
                    )}
                    data-slot="sheet-surface"
                >
                    <GlassBackdrop />
                    {dragSide === "bottom" && showGrabber ? (
                        <div
                            aria-hidden
                            className="before:bg-muted-foreground/35 pointer-events-none absolute inset-x-0 top-0 z-10 mx-auto flex h-6 w-24 items-start justify-center pt-1.5 before:h-[5px] before:w-9 before:rounded-full"
                        />
                    ) : null}
                    {showCloseButton ? (
                        <DrawerClose
                            aria-label={close.value}
                            className="bg-muted text-muted-foreground hover:bg-foreground/10 hover:text-foreground focus-visible:ring-ring absolute end-4 top-4 z-10 inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full transition-[background-color,color,scale] duration-150 outline-none after:absolute after:-inset-1.5 focus-visible:ring-2 active:scale-95 motion-reduce:transition-none"
                        >
                            <svg
                                aria-hidden="true"
                                className="size-4"
                                fill="none"
                                stroke="currentColor"
                                strokeLinecap="round"
                                strokeWidth={2.4}
                                viewBox="0 0 24 24"
                            >
                                <path d="M6 6l12 12M18 6L6 18" />
                            </svg>
                        </DrawerClose>
                    ) : null}
                    <OverlayHotkeys>{children}</OverlayHotkeys>
                </div>
            </DrawerContentPart>
        </>
    );
}

function SheetHeader({
    children,
    className,
    description,
    title,
    ...props
}: Omit<React.ComponentProps<"div">, "title"> & { description?: ReactNode; title?: ReactNode }) {
    const dragged = React.use(SideContext) !== null;
    return (
        <div
            data-slot="sheet-header"
            className={cn(
                dragged ? "flex shrink-0 flex-col gap-1 px-6 pt-6 pb-3" : "flex flex-col gap-0.5 p-4",
                className
            )}
            {...props}
        >
            {title === undefined ? null : <SheetTitle>{title}</SheetTitle>}
            {description === undefined ? null : <SheetDescription>{description}</SheetDescription>}
            {children}
        </div>
    );
}

function SheetTitle({ className, ...props }: Part<typeof DrawerTitle>) {
    const dragged = React.use(SideContext) !== null;
    const Title = dragged ? DrawerTitle : DialogTitle;
    return (
        <Title
            className={cn(
                dragged
                    ? "text-app-compact leading-6 font-semibold tracking-[-0.01em]"
                    : "text-app-title text-foreground font-medium",
                className
            )}
            {...props}
        />
    );
}

function SheetDescription({ className, ...props }: Part<typeof DrawerDescription>) {
    const dragged = React.use(SideContext) !== null;
    const Description = dragged ? DrawerDescription : DialogDescription;
    return (
        <Description
            className={cn(
                dragged ? "text-muted-foreground text-[15px] leading-5" : "text-muted-foreground text-app-body",
                className
            )}
            {...props}
        />
    );
}

/** The part that scrolls between a header and a footer that stay put. Its props go to the scrolled content. */
function SheetBody({ children, className, ...props }: Part<typeof ScrollAreaContent>) {
    return (
        <ScrollArea className="relative flex min-h-0 flex-1 flex-col">
            <ScrollAreaViewport className="min-h-0 flex-1 overscroll-contain outline-none">
                <ScrollAreaContent className={cn("px-6 pb-2", className)} {...props}>
                    {children}
                </ScrollAreaContent>
            </ScrollAreaViewport>
            <ScrollAreaScrollbar
                className="my-3 me-1 flex w-1.5 opacity-0 transition-opacity delay-300 data-hovering:opacity-100 data-hovering:delay-0 data-scrolling:opacity-100 data-scrolling:delay-0"
                orientation="vertical"
            >
                <ScrollAreaThumb className="bg-foreground/20 relative flex-1 rounded-full" />
            </ScrollAreaScrollbar>
        </ScrollArea>
    );
}

function SheetFooter({ className, ...props }: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="sheet-footer"
            className={cn("flex shrink-0 flex-col gap-2 px-6 pt-3 pb-6", className)}
            {...props}
        />
    );
}

function SheetClose(props: React.ComponentProps<typeof DrawerClose>) {
    const Close = React.use(SideContext) === null ? DialogClose : DrawerClose;
    return <Close {...props} />;
}

function SheetTrigger(props: React.ComponentProps<typeof DrawerTrigger>) {
    const Trigger = React.use(SideContext) === null ? DialogTrigger : DrawerTrigger;
    return <Trigger {...props} />;
}

export {
    Sheet,
    SheetBody,
    SheetClose,
    SheetContent,
    SheetDescription,
    SheetFooter,
    SheetHeader,
    SheetTitle,
    SheetTrigger,
};
