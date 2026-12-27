import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import * as React from "react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { flowInside } from "@/components/ui/flow-motion";
import { GlassBackdrop } from "@/components/ui/glass";
import { OverlayHotkeys } from "@/components/ui/overlay-hotkeys";
import { popupMotion } from "@/components/ui/popup-motion";
import { cn } from "@/lib/utils";

function Dialog({ ...props }: DialogPrimitive.Root.Props) {
    return <DialogPrimitive.Root data-slot="dialog" {...props} />;
}

function DialogPortal({ ...props }: DialogPrimitive.Portal.Props) {
    return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

function DialogOverlay({ className, ...props }: DialogPrimitive.Backdrop.Props) {
    return (
        <DialogPrimitive.Backdrop
            data-slot="dialog-overlay"
            className={cn(
                "fixed inset-0 isolate z-50 bg-[color-mix(in_srgb,var(--color-app-scrim)_20%,transparent)] transition-opacity duration-(--duration-app-dissolve) ease-(--ease-app-dissolve) data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none",
                className
            )}
            {...props}
        />
    );
}

function DialogContent({
    className,
    children,
    showCloseButton = true,
    ...props
}: DialogPrimitive.Popup.Props & {
    showCloseButton?: boolean;
}) {
    return (
        <DialogPortal>
            <DialogOverlay />
            <DialogPrimitive.Popup
                ref={popupMotion}
                data-slot="dialog-content"
                className={cn(
                    "app-shell ph-no-capture bg-app-float text-app-ink border-app-strong rounded-app-xl text-app-body fixed top-1/2 left-1/2 z-50 grid w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 border p-4 shadow-(--shadow-app-popover) outline-hidden transition-[opacity,scale] duration-(--duration-app-dissolve) ease-(--ease-app-dissolve) data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0 motion-reduce:transition-none sm:max-w-sm",
                    className
                )}
                {...props}
            >
                <GlassBackdrop />
                <OverlayHotkeys>{children}</OverlayHotkeys>
                {showCloseButton && (
                    <DialogPrimitive.Close
                        aria-label="Close"
                        data-slot="dialog-close"
                        render={
                            <Button variant="ghost" className="absolute top-2 right-2" size="icon-sm" type="button" />
                        }
                    >
                        <HugeiconsIcon icon={Cancel01Icon} strokeWidth={2} />
                    </DialogPrimitive.Close>
                )}
            </DialogPrimitive.Popup>
        </DialogPortal>
    );
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
    return <div data-slot="dialog-header" className={cn("flex flex-col gap-2", className)} {...props} />;
}

function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props) {
    return (
        <DialogPrimitive.Title
            data-slot="dialog-title"
            className={cn("text-app-title leading-none font-medium", className)}
            {...props}
        />
    );
}

function DialogDescription({ className, ...props }: DialogPrimitive.Description.Props) {
    return (
        <DialogPrimitive.Description
            data-slot="dialog-description"
            className={cn(
                "text-muted-foreground *:[a]:hover:text-foreground text-app-body *:[a]:underline *:[a]:underline-offset-3",
                className
            )}
            {...props}
        />
    );
}

interface DialogFrameProps {
    bodyClassName?: string;
    children?: ReactNode;
    className?: string;
    description?: ReactNode;
    descriptionClassName?: string;
    finalFocus?: DialogPrimitive.Popup.Props["finalFocus"];
    footer?: ReactNode;
    initialFocus?: DialogPrimitive.Popup.Props["initialFocus"];
    onOpenChange: (open: boolean) => void;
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
    role = "dialog",
    showCloseButton = true,
    title,
    titleClassName,
}: DialogFrameProps) {
    const opener = React.useRef<HTMLElement | null>(null);
    const restore = () => {
        const from = opener.current;
        opener.current = null;
        if (!from?.isConnected) {
            return null;
        }
        const active = document.activeElement;
        // `false` keeps Base UI's guard: focus that moved to another surface stays there.
        return active === document.body || active?.closest("[data-slot=dialog-content]") ? from : false;
    };
    return (
        <Dialog onOpenChange={onOpenChange} onOpenChangeComplete={onOpenChangeComplete} open={open}>
            <DialogPortal>
                <DialogOverlay className="duration-(--duration-app-dissolve) ease-(--ease-app-dissolve) motion-reduce:transition-none" />
                <DialogPrimitive.Popup
                    ref={popupMotion}
                    className={cn(
                        "app-shell ph-no-capture text-app-ink bg-app-band ring-app-ink/6 fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[448px] max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-[38px] p-2 shadow-(--shadow-app-dialog) ring-1 outline-hidden transition-[opacity,scale] duration-(--duration-app-dissolve) ease-(--ease-app-dissolve) data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0 motion-reduce:transition-none",
                        className
                    )}
                    data-slot="dialog-content"
                    finalFocus={finalFocus ?? restore}
                    initialFocus={initialFocus}
                    onFocusCapture={(event) => {
                        // A child autoFocus can fire before Base UI remembers the launcher, so note it here.
                        const from = event.relatedTarget;
                        if (
                            opener.current === null &&
                            from instanceof HTMLElement &&
                            !event.currentTarget.contains(from)
                        ) {
                            opener.current = from;
                        }
                    }}
                    role={role}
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
                                <DialogPrimitive.Title
                                    className={cn(
                                        "text-app-title leading-6 font-semibold tracking-[-0.01em]",
                                        titleClassName
                                    )}
                                >
                                    {title}
                                </DialogPrimitive.Title>
                                {description ? (
                                    <DialogPrimitive.Description
                                        className={cn("text-muted-foreground text-app-body", descriptionClassName)}
                                    >
                                        {description}
                                    </DialogPrimitive.Description>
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
                                <DialogPrimitive.Close
                                    aria-label="Close"
                                    className="text-muted-foreground bg-app-fill hover:bg-app-hover hover:text-app-ink focus-visible:ring-ring/30 absolute end-4 top-4 z-10 grid size-8 place-items-center rounded-full transition-colors outline-none focus-visible:ring-3"
                                    type="button"
                                >
                                    <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={2} />
                                </DialogPrimitive.Close>
                            ) : null}
                        </div>
                        {footer ? (
                            <div className="[&>*]:text-app-title flex shrink-0 items-center gap-3 px-2.5 pt-2.5 pb-0.5 [&>*]:h-11 [&>*]:min-w-0 [&>*]:flex-1 [&>*]:rounded-full">
                                {footer}
                            </div>
                        ) : null}
                    </OverlayHotkeys>
                </DialogPrimitive.Popup>
            </DialogPortal>
        </Dialog>
    );
}

export {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFrame,
    DialogHeader,
    DialogOverlay,
    DialogPortal,
    DialogTitle,
};
