import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import {
    AlertDialog,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from "@/components/ui/drawer";
import { flowInside } from "@/components/ui/flow-motion";
import { cn } from "@/lib/utils";
import { useViewport } from "@/lib/viewport";

const DESKTOP_DIALOG =
    "app-shell ph-no-capture bg-app-float text-app-ink border-app-strong rounded-app-lg text-app-body fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[460px] max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col gap-0 overflow-hidden border p-0 shadow-(--shadow-app-popover) outline-hidden transition-[opacity,scale] duration-(--duration-app-dissolve) ease-(--ease-app-dissolve) data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0 motion-reduce:transition-none sm:max-w-[460px]";

const PHONE_DRAWER =
    "app-shell ph-no-capture bg-app-group text-app-ink border-app-rule max-h-[85dvh] pb-[max(1rem,env(safe-area-inset-bottom))] data-[swipe-direction=down]:rounded-t-app-lg data-[swipe-direction=down]:border-t-0";

const CLOSE = "text-muted-foreground hover:text-app-ink flex-none";

const DESKTOP_FOOTER =
    "border-app-rule flex shrink-0 flex-wrap items-center justify-end gap-2.5 border-t px-5 py-3.5 [&>*]:h-9.5 [&>*]:min-w-0 [&>*]:rounded-app-sm";

const PHONE_FOOTER =
    "border-app-rule flex shrink-0 flex-wrap items-center justify-end gap-2 border-t px-4 py-3 [&>*]:min-h-11 [&>*]:min-w-0 [&>*]:rounded-app-sm";

/** The goal form dialog: a flat card on desktop and a bottom drawer on phones. */
export function GoalDialog({
    bodyClassName,
    children,
    footer,
    finalFocus,
    initialFocus,
    onClose,
    open,
    showCloseButton = true,
    title,
}: {
    bodyClassName?: string;
    children: ReactNode;
    finalFocus: () => HTMLElement | null;
    footer?: ReactNode;
    initialFocus?: () => HTMLElement | null;
    onClose: () => void;
    open: boolean;
    showCloseButton?: boolean;
    title: ReactNode;
}) {
    const { dialog } = useIntlayer("dashboard-goals");
    const phone = useViewport({ below: 40 });
    if (phone) {
        return (
            <Drawer
                onOpenChange={(next) => (next ? undefined : onClose())}
                open={open}
                showSwipeHandle
                swipeDirection="down"
            >
                <DrawerContent className={PHONE_DRAWER} finalFocus={finalFocus} initialFocus={initialFocus}>
                    <div className="flex shrink-0 items-start gap-2 px-5 pt-4 pb-1.5">
                        <DrawerTitle className="text-app-heading min-w-0 flex-1 leading-6 font-semibold tracking-[-0.01em]">
                            {title}
                        </DrawerTitle>
                        {showCloseButton ? (
                            <Button
                                aria-label={dialog.close.value}
                                className={cn(CLOSE, "-me-2 -mt-1 size-11")}
                                onClick={onClose}
                                size="icon-sm"
                                type="button"
                                variant="ghost"
                            >
                                <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={2} />
                            </Button>
                        ) : null}
                    </div>
                    <div
                        className={cn(
                            "flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-5 pt-2 pb-5",
                            bodyClassName
                        )}
                        ref={flowInside}
                    >
                        {children}
                    </div>
                    {footer ? <div className={PHONE_FOOTER}>{footer}</div> : null}
                </DrawerContent>
            </Drawer>
        );
    }
    return (
        <Dialog onOpenChange={(next) => (next ? undefined : onClose())} open={open}>
            <DialogContent
                className={DESKTOP_DIALOG}
                finalFocus={finalFocus}
                initialFocus={initialFocus}
                showCloseButton={false}
            >
                <div className="flex shrink-0 items-start gap-2 px-5 pt-[18px] pb-1.5">
                    <DialogTitle className="text-app-title min-w-0 flex-1 leading-6 font-semibold tracking-[-0.01em]">
                        {title}
                    </DialogTitle>
                    {showCloseButton ? (
                        <Button
                            aria-label={dialog.close.value}
                            className={cn(CLOSE, "-me-1 -mt-1 size-8")}
                            onClick={onClose}
                            size="icon-sm"
                            type="button"
                            variant="ghost"
                        >
                            <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={2} />
                        </Button>
                    ) : null}
                </div>
                <div
                    className={cn("flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 pt-2 pb-3.5", bodyClassName)}
                    ref={flowInside}
                >
                    {children}
                </div>
                {footer ? <div className={DESKTOP_FOOTER}>{footer}</div> : null}
            </DialogContent>
        </Dialog>
    );
}

/** The goal confirmation: an alert dialog on desktop and a bottom drawer on phones. */
export function GoalConfirm({
    description,
    finalFocus,
    footer,
    onClose,
    open,
    title,
}: {
    description: ReactNode;
    finalFocus: () => HTMLElement | null;
    footer: ReactNode;
    onClose: () => void;
    open: boolean;
    title: ReactNode;
}) {
    const phone = useViewport({ below: 40 });
    if (phone) {
        return (
            <Drawer
                onOpenChange={(next) => (next ? undefined : onClose())}
                open={open}
                showSwipeHandle
                swipeDirection="down"
            >
                <DrawerContent className={PHONE_DRAWER} finalFocus={finalFocus} role="alertdialog">
                    <div className="flex shrink-0 flex-col gap-1.5 px-5 pt-5 pb-4">
                        <DrawerTitle className="text-app-heading leading-6 font-semibold tracking-[-0.01em]">
                            {title}
                        </DrawerTitle>
                        <DrawerDescription className="text-app-body text-muted-foreground text-wrap">
                            {description}
                        </DrawerDescription>
                    </div>
                    <div className={PHONE_FOOTER}>{footer}</div>
                </DrawerContent>
            </Drawer>
        );
    }
    return (
        <AlertDialog onOpenChange={(next) => (next ? undefined : onClose())} open={open}>
            <AlertDialogContent className={DESKTOP_DIALOG} finalFocus={finalFocus}>
                <div className="flex flex-col gap-1.5 px-5 pt-5 pb-4">
                    <AlertDialogTitle className="text-app-title leading-6 font-semibold tracking-[-0.01em]">
                        {title}
                    </AlertDialogTitle>
                    <AlertDialogDescription className="text-app-body text-muted-foreground text-wrap">
                        {description}
                    </AlertDialogDescription>
                </div>
                <div className={DESKTOP_FOOTER}>{footer}</div>
            </AlertDialogContent>
        </AlertDialog>
    );
}
