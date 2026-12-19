import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useRef } from "react";
import type { FocusEvent, ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import {
    AlertDialog,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerTitle } from "@/components/ui/drawer";
import { useViewport } from "@/lib/viewport";

const WIDTHS = {
    confirm: "w-[448px] sm:max-w-[448px]",
    form: "w-[512px] sm:max-w-[512px]",
} as const;

export type DialogSize = keyof typeof WIDTHS;
export type FinalFocus = () => HTMLElement | null | boolean;

const CLOSE = "text-muted-foreground hover:text-app-ink -me-1 shrink-0";

export function usePhoneDialog() {
    return useViewport({ below: 40 });
}

function useOpener() {
    const opener = useRef<HTMLElement | null>(null);
    const restore = () => {
        const from = opener.current;
        opener.current = null;
        if (!from?.isConnected) {
            return null;
        }
        const active = document.activeElement;
        return active === document.body || active?.closest("[data-slot=dialog-content], [data-slot=drawer-popup]")
            ? from
            : false;
    };
    const capture = (event: FocusEvent<HTMLElement>) => {
        const from = event.relatedTarget;
        if (opener.current === null && from instanceof HTMLElement && !event.currentTarget.contains(from)) {
            opener.current = from;
        }
    };
    return { capture, restore };
}

interface FormShellProps {
    children?: ReactNode;
    finalFocus?: FinalFocus;
    footer: ReactNode;
    footerLead?: ReactNode;
    inert?: boolean;
    onClose: () => void;
    onExited?: () => void;
    open: boolean;
    showCloseButton?: boolean;
    size?: DialogSize;
    title: ReactNode;
}

function CloseButton({ className, onClose }: { className?: string; onClose: () => void }) {
    const copy = useIntlayer("dashboard-recurring-dialogs");
    return (
        <Button
            aria-label={copy.actions.close.value}
            className={className}
            onClick={onClose}
            size="icon-sm"
            type="button"
            variant="ghost"
        >
            <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={2} />
        </Button>
    );
}

/** Desktop form dialog over the scrim, and the same form in a bottom Drawer on phones. */
export function FormShell({
    children,
    finalFocus,
    footer,
    footerLead,
    inert,
    onClose,
    onExited,
    open,
    showCloseButton = true,
    size = "form",
    title,
}: FormShellProps) {
    const { capture, restore } = useOpener();
    const phone = usePhoneDialog();
    const copy = useIntlayer("dashboard-recurring-dialogs");
    if (phone) {
        return (
            <Drawer
                onOpenChange={(next) => {
                    if (!next) {
                        onClose();
                    }
                }}
                onOpenChangeComplete={(next) => {
                    if (!next) {
                        onExited?.();
                    }
                }}
                open={open}
                showSwipeHandle
                swipeDirection="down"
            >
                <DrawerContent
                    className="app-shell ph-no-capture bg-app-float text-app-ink border-app-rule data-[swipe-direction=down]:rounded-t-app-2xl max-h-[90dvh]"
                    finalFocus={finalFocus ?? restore}
                    inert={inert}
                    onFocusCapture={capture}
                >
                    <div className="flex shrink-0 items-start gap-2 px-4 pt-1 pb-2">
                        <DrawerTitle className="text-app-title text-app-ink min-w-0 flex-1 text-left leading-6 font-semibold tracking-[-0.01em] wrap-anywhere whitespace-normal">
                            {title}
                        </DrawerTitle>
                        {showCloseButton ? (
                            <DrawerClose
                                render={
                                    <Button
                                        aria-label={copy.actions.close.value}
                                        className={CLOSE}
                                        size="icon-sm"
                                        type="button"
                                        variant="ghost"
                                    />
                                }
                            >
                                <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={2} />
                            </DrawerClose>
                        ) : null}
                    </div>
                    <div className="@container flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-4 pt-1 pb-2">
                        {children}
                    </div>
                    <div className="[&>*]:rounded-app-sm flex shrink-0 items-center justify-end gap-2 px-4 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] [&>*]:min-h-11 [&>*]:min-w-0 [&>*]:flex-1">
                        {footer}
                    </div>
                </DrawerContent>
            </Drawer>
        );
    }
    return (
        <Dialog
            onOpenChange={(next) => {
                if (!next) {
                    onClose();
                }
            }}
            onOpenChangeComplete={(next) => {
                if (!next) {
                    onExited?.();
                }
            }}
            open={open}
        >
            <DialogContent
                className={`app-shell ph-no-capture bg-app-group text-app-ink border-app-rule rounded-app-2xl flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden border p-0 shadow-(--shadow-app-dialog) ${WIDTHS[size]}`}
                finalFocus={finalFocus ?? restore}
                inert={inert}
                onFocusCapture={capture}
                showCloseButton={false}
            >
                <div className="flex shrink-0 items-start gap-2 px-5 pt-5 pb-2">
                    <DialogTitle className="text-app-title text-app-ink min-w-0 flex-1 leading-6 font-semibold tracking-[-0.01em] wrap-anywhere whitespace-normal">
                        {title}
                    </DialogTitle>
                    {showCloseButton ? <CloseButton className={CLOSE} onClose={onClose} /> : null}
                </div>
                <div className="@container flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-5 pt-1 pb-2">
                    {children}
                </div>
                <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 px-5 pt-2 pb-4">
                    {footerLead ? <div className="me-auto flex min-w-0 items-center">{footerLead}</div> : null}
                    {footer}
                </div>
            </DialogContent>
        </Dialog>
    );
}

interface ConfirmShellProps {
    children: ReactNode;
    finalFocus?: FinalFocus;
    footer: ReactNode;
    onClose: () => void;
    open: boolean;
    title: ReactNode;
}

/** A 448px AlertDialog without a close X on desktop, and a bottom Drawer on phones. */
export function ConfirmShell({ children, finalFocus, footer, onClose, open, title }: ConfirmShellProps) {
    const { capture, restore } = useOpener();
    const phone = usePhoneDialog();
    if (phone) {
        return (
            <Drawer
                onOpenChange={(next) => {
                    if (!next) {
                        onClose();
                    }
                }}
                open={open}
                showSwipeHandle
                swipeDirection="down"
            >
                <DrawerContent
                    className="app-shell ph-no-capture bg-app-float text-app-ink border-app-rule data-[swipe-direction=down]:rounded-t-app-2xl max-h-[90dvh]"
                    finalFocus={finalFocus ?? restore}
                    onFocusCapture={capture}
                    role="alertdialog"
                >
                    <div className="flex shrink-0 flex-col gap-2 px-4 pt-2 pb-4">
                        <DrawerTitle className="text-app-title text-app-ink text-left leading-6 font-semibold tracking-[-0.01em] wrap-anywhere whitespace-normal">
                            {title}
                        </DrawerTitle>
                        <DrawerDescription className="text-app-body text-app-ink flex flex-col gap-2 text-wrap">
                            {children}
                        </DrawerDescription>
                    </div>
                    <div className="[&>*]:rounded-app-sm flex shrink-0 items-center justify-end gap-2 px-4 pt-2 pb-[max(1.5rem,env(safe-area-inset-bottom))] [&>*]:min-h-11 [&>*]:min-w-0 [&>*]:flex-1">
                        {footer}
                    </div>
                </DrawerContent>
            </Drawer>
        );
    }
    return (
        <AlertDialog
            onOpenChange={(next) => {
                if (!next) {
                    onClose();
                }
            }}
            open={open}
        >
            <AlertDialogContent
                className="app-shell ph-no-capture bg-app-group text-app-ink border-app-rule rounded-app-2xl flex min-h-0 flex-col gap-0 overflow-hidden border p-0 shadow-(--shadow-app-dialog) sm:max-w-[448px]"
                finalFocus={finalFocus ?? restore}
                onFocusCapture={capture}
            >
                <div className="flex shrink-0 flex-col gap-2 px-5 pt-5 pb-4">
                    <AlertDialogTitle className="text-app-title text-app-ink leading-6 font-semibold tracking-[-0.01em] wrap-anywhere whitespace-normal">
                        {title}
                    </AlertDialogTitle>
                    <AlertDialogDescription className="text-app-body text-app-ink flex flex-col gap-2 text-wrap">
                        {children}
                    </AlertDialogDescription>
                </div>
                <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 px-5 pt-0 pb-4">{footer}</div>
            </AlertDialogContent>
        </AlertDialog>
    );
}
