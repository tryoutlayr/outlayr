import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
    DialogBackdrop,
    DialogClose as DialogClosePart,
    DialogContent as DialogContentPart,
    DialogDescription as DialogDescriptionPart,
    Dialog as DialogRoot,
    DialogTitle as DialogTitlePart,
    DialogViewport,
} from "@ui-sdk/react/dialog";
import type { DialogProps } from "@ui-sdk/react/dialog";
import {
    ScrollArea,
    ScrollAreaContent,
    ScrollAreaScrollbar,
    ScrollAreaThumb,
    ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import * as React from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import { flowInside } from "@/components/ui/flow-motion";
import { GlassBackdrop } from "@/components/ui/glass";
import { OverlayHotkeys } from "@/components/ui/overlay-hotkeys";
import { popupContainer } from "@/components/ui/popup-container";
import { popupMotion } from "@/components/ui/popup-motion";
import { cn } from "@/lib/utils";

import { Dim } from "./dim";
import { useSurfaceFocus } from "./surface-focus";
import "./close-press";

/** A kit part that takes our classes, so its class name and children are plain values. */
type Part<Component extends React.ElementType> = Omit<React.ComponentProps<Component>, "children" | "className"> & {
    children?: ReactNode;
    className?: string;
};

type ContentProps = Part<typeof DialogContentPart>;

/**
 * `float` is the card every screen grew up with; `inset` is a panel in a band and `plain` one ruled surface.
 * `bare` is only the dialog: its caller brings the backdrop, the surface and the way out.
 */
type DialogVariant = "bare" | "float" | "inset" | "plain";

interface DialogLook {
    /** Where an inset dialog's footer goes: the band under its panel. */
    band?: HTMLElement | null;
    showCloseButton: boolean;
    variant: DialogVariant;
}

const LookContext = React.createContext<DialogLook>({ showCloseButton: true, variant: "float" });

/** In the body, so a dialog's form never nests in a page form and the dialog is no child of the row that opened it. */
function Dialog(props: DialogProps) {
    return <DialogRoot container={popupContainer} {...props} />;
}

function DialogOverlay({ className, ...props }: Part<typeof DialogBackdrop>) {
    return (
        <DialogBackdrop
            className={cn(
                // A dialog opened from inside another adds no second dim over the one below it.
                "bg-[color-mix(in_srgb,var(--color-app-scrim)_20%,transparent)] transition-opacity duration-(--duration-app-dissolve) ease-(--ease-app-dissolve) data-ending-style:opacity-0 data-nested:hidden data-starting-style:opacity-0 data-takes-over:data-starting-style:opacity-100 motion-reduce:transition-none",
                className
            )}
            render={<Dim />}
            {...props}
        />
    );
}

const SHELL =
    "text-popover-foreground relative flex max-h-[calc(100dvh-2rem)] min-h-0 w-full origin-top translate-y-[calc(-0.75rem*var(--dialog-stack,0))] scale-[calc(1-0.05*var(--dialog-stack,0))] flex-col outline-none transition-[opacity,scale,translate] duration-200 ease-[cubic-bezier(0.2,0,0,1)] after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:bg-black/0 after:transition-colors after:duration-200 after:content-[''] data-ending-style:scale-95 data-ending-style:opacity-0 data-nested-open:after:bg-black/10 data-starting-style:translate-y-2 data-starting-style:scale-95 data-starting-style:opacity-0 motion-reduce:transition-none max-sm:max-h-[calc(100dvh-1rem)] dark:data-nested-open:after:bg-black/30";

const SHELLS = {
    inset: "rounded-[38px] bg-[color-mix(in_oklab,var(--popover),black_5%)] p-2 shadow-xl ring-1 ring-foreground/[0.06] dark:bg-[color-mix(in_oklab,var(--popover),black_14%)]",
    plain: "bg-popover overflow-hidden rounded-[28px] border shadow-xl",
};

const PANELS = {
    inset: "bg-popover relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-[30px] shadow-xs",
    plain: "relative flex min-h-0 flex-1 flex-col",
};

const SIZES = { sm: "max-w-sm", md: "max-w-md", lg: "max-w-xl" };

const HEADERS: Record<DialogVariant, string | undefined> = {
    bare: undefined,
    float: "flex flex-col gap-2",
    inset: "flex shrink-0 flex-col gap-1 px-5 pt-5 pb-3",
    plain: "flex shrink-0 flex-col gap-1 px-6 pt-6 pb-4",
};

const PANEL_TITLE = "text-app-compact leading-6 font-semibold tracking-[-0.01em]";

const TITLES: Record<DialogVariant, string | undefined> = {
    bare: undefined,
    float: "text-app-title leading-none font-medium",
    inset: PANEL_TITLE,
    plain: PANEL_TITLE,
};

const PANEL_DESCRIPTION = "text-muted-foreground text-[15px] leading-[22px]";

const DESCRIPTIONS: Record<DialogVariant, string | undefined> = {
    bare: undefined,
    float: "text-muted-foreground *:[a]:hover:text-foreground text-app-body *:[a]:underline *:[a]:underline-offset-3",
    inset: PANEL_DESCRIPTION,
    plain: PANEL_DESCRIPTION,
};

const BODIES: Record<DialogVariant, { content?: string; root?: string }> = {
    bare: {},
    float: {},
    inset: { content: "px-5 pb-5", root: "first:pt-5" },
    plain: { content: "px-6 pb-6", root: "first:pt-6" },
};

const FOOTERS: Record<DialogVariant, string | undefined> = {
    bare: undefined,
    float: undefined,
    inset: "gap-3 px-[10px] pt-2.5 pb-0.5 *:h-11 *:min-w-0 *:flex-1 *:rounded-full",
    plain: "bg-muted/50 justify-end gap-2 border-t px-6 py-3.5",
};

type DialogContentProps = ContentProps &
    (
        | { showCloseButton?: never; size?: never; variant: "bare" }
        | { showCloseButton?: boolean; size?: never; variant?: "float" }
        | { showCloseButton?: boolean; size?: keyof typeof SIZES; variant: "inset" | "plain" }
    );

function DialogContent({
    children,
    className,
    finalFocus,
    initialFocus,
    role,
    showCloseButton = true,
    size = "md",
    variant = "float",
    ...props
}: DialogContentProps) {
    const [band, setBand] = React.useState<HTMLElement | null>(null);
    const focus = useSurfaceFocus({ finalFocus, initialFocus });
    // The kit keeps its own role over a passed one and yields only to the element it renders.
    const surface = <div role={role} {...focus.surface} />;
    const look = { band, showCloseButton, variant };
    if (variant === "bare") {
        return (
            <DialogContentPart
                className={cn("app-shell ph-no-capture", className)}
                {...focus.part}
                render={surface}
                {...props}
            >
                {/* oxlint-disable-next-line react/jsx-no-constructed-context-values -- the compiler caches the object for this provider. */}
                <LookContext value={look}>
                    <OverlayHotkeys>{children}</OverlayHotkeys>
                </LookContext>
            </DialogContentPart>
        );
    }
    if (variant === "float") {
        return (
            <>
                <DialogOverlay />
                <DialogContentPart
                    ref={popupMotion}
                    className={cn(
                        "app-shell ph-no-capture bg-app-float text-app-ink border-app-strong rounded-app-xl text-app-body fixed top-1/2 left-1/2 grid w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 border p-4 shadow-(--shadow-app-popover) outline-hidden transition-[opacity,scale] duration-(--duration-app-dissolve) ease-(--ease-app-dissolve) data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0 motion-reduce:transition-none sm:max-w-sm",
                        className
                    )}
                    {...focus.part}
                    render={surface}
                    {...props}
                >
                    <GlassBackdrop />
                    <OverlayHotkeys>{children}</OverlayHotkeys>
                    {showCloseButton ? (
                        <DialogClosePart
                            aria-label="Close"
                            render={<Button variant="ghost" className="absolute top-2 right-2" size="icon-sm" />}
                        >
                            <HugeiconsIcon icon={Cancel01Icon} strokeWidth={2} />
                        </DialogClosePart>
                    ) : null}
                </DialogContentPart>
            </>
        );
    }
    return (
        <>
            <DialogBackdrop
                className="bg-black/40 transition-opacity duration-200 data-ending-style:opacity-0 data-nested:hidden data-starting-style:opacity-0 data-takes-over:data-starting-style:opacity-100 motion-reduce:transition-none"
                render={<Dim />}
            />
            {/* The viewport centres it, or sets it on a phone's bottom edge, so its own transform is free to move. */}
            <DialogViewport className="grid place-items-center overflow-hidden p-4 max-sm:items-end max-sm:p-2">
                <DialogContentPart
                    ref={popupMotion}
                    className={cn("app-shell ph-no-capture", SHELL, SHELLS[variant], SIZES[size], className)}
                    data-variant={variant}
                    {...focus.part}
                    render={surface}
                    {...props}
                >
                    {/* oxlint-disable-next-line react/jsx-no-constructed-context-values -- the compiler caches the object for this provider. */}
                    <LookContext value={look}>
                        <div className={PANELS[variant]} data-slot="dialog-panel">
                            <OverlayHotkeys>{children}</OverlayHotkeys>
                            {/* Last in the panel, so opening lands on the task and not on the way out. */}
                            {showCloseButton ? (
                                <DialogClosePart
                                    aria-label="Close"
                                    className="bg-muted text-muted-foreground hover:bg-foreground/10 hover:text-foreground focus-visible:ring-ring absolute end-4 top-4 z-10 inline-flex size-8 cursor-pointer items-center justify-center rounded-full transition-[background-color,color,scale] duration-150 outline-none after:absolute after:-inset-1.5 focus-visible:ring-2 active:scale-95 motion-reduce:transition-none [&_svg]:size-4"
                                >
                                    <svg
                                        aria-hidden="true"
                                        fill="none"
                                        stroke="currentColor"
                                        strokeLinecap="round"
                                        strokeWidth={2.4}
                                        viewBox="0 0 24 24"
                                    >
                                        <path d="M6 6l12 12M18 6L6 18" />
                                    </svg>
                                </DialogClosePart>
                            ) : null}
                        </div>
                        {variant === "inset" ? (
                            <div className="contents" data-slot="dialog-band" ref={setBand} />
                        ) : null}
                    </LookContext>
                </DialogContentPart>
            </DialogViewport>
        </>
    );
}

function DialogHeader({
    children,
    className,
    description,
    title,
    ...props
}: Omit<React.ComponentProps<"div">, "title"> & { description?: ReactNode; title?: ReactNode }) {
    const { showCloseButton, variant } = React.use(LookContext);
    return (
        <div
            data-slot="dialog-header"
            className={cn(
                HEADERS[variant],
                // Room for the close button a panel keeps in its corner.
                (variant === "inset" || variant === "plain") && showCloseButton && "pe-14",
                className
            )}
            {...props}
        >
            {title === undefined ? null : <DialogTitle>{title}</DialogTitle>}
            {description === undefined ? null : <DialogDescription>{description}</DialogDescription>}
            {children}
        </div>
    );
}

function DialogTitle({ className, ...props }: Part<typeof DialogTitlePart>) {
    const { variant } = React.use(LookContext);
    return <DialogTitlePart className={cn(TITLES[variant], className)} {...props} />;
}

function DialogDescription({ className, ...props }: Part<typeof DialogDescriptionPart>) {
    const { variant } = React.use(LookContext);
    return <DialogDescriptionPart className={cn(DESCRIPTIONS[variant], className)} {...props} />;
}

/** The part that scrolls between a header and a footer that stay put. Its props go to the scrolled content. */
function DialogBody({ children, className, ...props }: Part<typeof ScrollAreaContent>) {
    const { variant } = React.use(LookContext);
    return (
        <ScrollArea
            className={cn(
                "before:bg-border relative flex min-h-0 flex-1 flex-col before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:z-20 before:h-px before:opacity-0 before:transition-opacity before:content-[''] data-overflow-y:not-data-at-y-start:before:opacity-100",
                BODIES[variant].root
            )}
        >
            <ScrollAreaViewport className="min-h-0 flex-1 overscroll-contain rounded-[inherit] outline-none">
                <ScrollAreaContent className={cn("flex flex-col gap-4", BODIES[variant].content, className)} {...props}>
                    {children}
                </ScrollAreaContent>
            </ScrollAreaViewport>
            <ScrollAreaScrollbar
                className="my-2 me-1 flex w-1.5 opacity-0 transition-opacity delay-300 data-hovering:opacity-100 data-hovering:delay-0 data-scrolling:opacity-100 data-scrolling:delay-0"
                orientation="vertical"
            >
                <ScrollAreaThumb className="bg-foreground/20 relative flex-1 rounded-full" />
            </ScrollAreaScrollbar>
        </ScrollArea>
    );
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
    const { band, variant } = React.use(LookContext);
    const footer = (
        <div
            data-slot="dialog-footer"
            className={cn(
                "*:data-[variant=secondary]:bg-popover flex shrink-0 items-center *:data-[variant=secondary]:shadow-xs *:data-[variant=secondary]:hover:not-disabled:bg-[color-mix(in_oklab,var(--popover),var(--foreground)_5%)]",
                FOOTERS[variant],
                className
            )}
            {...props}
        />
    );
    if (variant !== "inset") {
        return footer;
    }
    return band ? createPortal(footer, band) : null;
}

/** A handler that keeps the dialog open calls `details.cancel()`. */
type DialogOpenChange = NonNullable<DialogProps["onOpenChange"]>;

interface DialogFrameProps {
    bodyClassName?: string;
    children?: ReactNode;
    className?: string;
    description?: ReactNode;
    descriptionClassName?: string;
    finalFocus?: ContentProps["finalFocus"];
    footer?: ReactNode;
    initialFocus?: ContentProps["initialFocus"];
    onOpenChange: DialogOpenChange;
    /** Runs once the open or close motion has finished. */
    onOpenChangeComplete?: (open: boolean) => void;
    open: boolean;
    panelClassName?: string;
    role?: "dialog" | "alertdialog";
    showCloseButton?: boolean;
    title: ReactNode;
    titleClassName?: string;
}

/** The app's dialog: a panel in a darker band, with the answers sitting in the band under it. */
function DialogFrame({
    bodyClassName,
    children,
    className,
    description,
    descriptionClassName,
    finalFocus,
    footer,
    initialFocus,
    onOpenChange,
    onOpenChangeComplete,
    open,
    panelClassName,
    role,
    showCloseButton = true,
    title,
    titleClassName,
}: DialogFrameProps) {
    const focus = useSurfaceFocus({ finalFocus, initialFocus });
    return (
        <Dialog onOpenChange={onOpenChange} onOpenChangeComplete={onOpenChangeComplete} open={open}>
            <DialogOverlay />
            <DialogContentPart
                ref={popupMotion}
                className={cn(
                    "app-shell ph-no-capture text-app-ink bg-app-band ring-app-ink/6 fixed top-1/2 left-1/2 flex max-h-[calc(100dvh-2rem)] w-[448px] max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-[38px] p-2 shadow-(--shadow-app-dialog) ring-1 outline-hidden transition-[opacity,scale] duration-(--duration-app-dissolve) ease-(--ease-app-dissolve) data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0 motion-reduce:transition-none",
                    className
                )}
                {...focus.part}
                // The kit keeps its own role over a passed one and yields only to the element it renders.
                render={<div role={role} {...focus.surface} />}
            >
                <GlassBackdrop />
                <OverlayHotkeys>
                    <div
                        className={cn(
                            "bg-app-group relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-[30px] shadow-(--shadow-app-panel)",
                            panelClassName
                        )}
                    >
                        <div className="flex shrink-0 flex-col gap-1 px-5 pe-14 pt-5 pb-3">
                            <DialogTitlePart
                                className={cn(
                                    "text-app-title leading-6 font-semibold tracking-[-0.01em]",
                                    titleClassName
                                )}
                            >
                                {title}
                            </DialogTitlePart>
                            {description ? (
                                <DialogDescriptionPart
                                    className={cn("text-muted-foreground text-app-body", descriptionClassName)}
                                >
                                    {description}
                                </DialogDescriptionPart>
                            ) : null}
                        </div>
                        <div
                            className={cn(
                                "flex min-h-0 flex-1 [scrollbar-width:thin] flex-col gap-4 overflow-y-auto px-5 pt-2 pb-5",
                                bodyClassName
                            )}
                            ref={flowInside}
                        >
                            {children}
                        </div>
                        {showCloseButton ? (
                            <DialogClosePart
                                aria-label="Close"
                                className="text-muted-foreground bg-app-fill hover:bg-app-hover hover:text-app-ink focus-visible:ring-ring/30 absolute end-4 top-4 z-10 grid size-8 place-items-center rounded-full transition-colors outline-none focus-visible:ring-3"
                            >
                                <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={2} />
                            </DialogClosePart>
                        ) : null}
                    </div>
                    {footer ? (
                        <div className="[&>*]:text-app-title flex shrink-0 items-center gap-3 px-2.5 pt-2.5 pb-0.5 [&>*]:h-11 [&>*]:min-w-0 [&>*]:flex-1 [&>*]:rounded-full">
                            {footer}
                        </div>
                    ) : null}
                </OverlayHotkeys>
            </DialogContentPart>
        </Dialog>
    );
}

export { DialogClose, DialogTrigger } from "@ui-sdk/react/dialog";
export {
    Dialog,
    DialogBody,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogFrame,
    DialogHeader,
    DialogOverlay,
    DialogTitle,
};
export type { DialogContentProps, DialogOpenChange };
