import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { useRef } from "react";
import type { FocusEvent, ReactElement, ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Drawer, DrawerClose, DrawerContent, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";
import { useViewport } from "@/lib/viewport";

export const usePhoneDialog = () => useViewport({ below: 40 });

function useOpener() {
    const opener = useRef<HTMLElement | null>(null);
    const restore = () => {
        const from = opener.current;
        opener.current = null;
        if (!from?.isConnected) {
            return null;
        }
        const active = document.activeElement;
        return active === document.body ||
            active?.closest("[data-slot=dialog-content], [data-slot=alert-dialog-content], [data-slot=drawer-popup]")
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

function CloseButton({ className, onClose }: { className?: string; onClose: () => void }) {
    const { close } = useIntlayer("dashboard-import");
    return (
        <Button
            aria-label={close.value}
            className={className}
            onClick={onClose}
            size="icon-sm"
            type="button"
            variant="ghost"
        >
            <Glyph icon={Cancel01Icon} size={16} />
        </Button>
    );
}

interface DialogShellProps {
    children: ReactNode;
    footer: ReactNode;
    footerLead?: ReactNode;
    onClose: () => void;
    onExited?: () => void;
    open: boolean;
    title: ReactNode;
}

const DESKTOP_DIALOG =
    "app-shell ph-no-capture bg-app-group text-app-ink border-app-rule rounded-app-2xl flex max-h-[calc(100dvh-2rem)] w-[480px] max-w-[calc(100%-2rem)] sm:max-w-[480px] flex-col gap-0 overflow-hidden border p-0 shadow-(--shadow-app-dialog)";

/** A 480px dialog on desktop that becomes a bottom Drawer on phones. */
export function ImportDialog({ children, footer, footerLead, onClose, onExited, open, title }: DialogShellProps) {
    const phone = usePhoneDialog();
    const copy = useIntlayer("dashboard-import");
    const { capture, restore } = useOpener();
    const close = () => onClose();
    if (phone) {
        return (
            <Drawer
                onOpenChange={(next) => {
                    if (!next) {
                        close();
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
                    className="app-shell ph-no-capture bg-app-float text-app-ink border-app-rule data-[swipe-direction=down]:rounded-t-app-2xl max-h-[90dvh] [--spacing-app-control:44px]"
                    finalFocus={restore}
                    onFocusCapture={capture}
                >
                    <div className="flex shrink-0 items-center gap-2 px-4 pt-1 pb-1">
                        <DrawerTitle className="text-app-title text-app-ink min-w-0 flex-1 text-left leading-6 font-semibold tracking-[-0.01em] wrap-anywhere whitespace-normal">
                            {title}
                        </DrawerTitle>
                        <DrawerClose
                            render={
                                <Button
                                    aria-label={copy.close.value}
                                    className="text-muted-foreground hover:text-app-ink -me-1 shrink-0 max-sm:size-11"
                                    size="icon-sm"
                                    type="button"
                                    variant="ghost"
                                />
                            }
                        >
                            <Glyph icon={Cancel01Icon} size={16} />
                        </DrawerClose>
                    </div>
                    <div className="@container flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-4 pt-1 pb-2">
                        {children}
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-4 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] [&_button]:min-h-11">
                        {footerLead ? <div className="me-auto flex min-w-0 items-center">{footerLead}</div> : null}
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
                    close();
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
                className={DESKTOP_DIALOG}
                finalFocus={restore}
                onFocusCapture={capture}
                showCloseButton={false}
            >
                <div className="flex shrink-0 items-start gap-2 px-5 pt-5 pb-2">
                    <DialogTitle className="text-app-title text-app-ink min-w-0 flex-1 leading-6 font-semibold tracking-[-0.01em] wrap-anywhere whitespace-normal">
                        {title}
                    </DialogTitle>
                    <CloseButton
                        className="text-muted-foreground hover:text-app-ink -me-1 shrink-0 max-sm:size-11"
                        onClose={close}
                    />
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

interface ConfirmProps {
    cancelLabel: ReactNode;
    children?: ReactNode;
    confirmLabel: ReactNode;
    description: ReactNode;
    onClose: () => void;
    onConfirm: () => void;
    onOpenChange?: (open: boolean) => void;
    open: boolean;
    title: ReactNode;
}

const DESKTOP_CONFIRM =
    "app-shell ph-no-capture bg-app-group text-app-ink border-app-rule rounded-app-2xl flex w-[448px] max-w-[calc(100%-2rem)] flex-col sm:max-w-[448px] gap-0 overflow-hidden p-0 shadow-(--shadow-app-dialog)";

/** A destructive confirmation: AlertDialog without a close X on desktop, a Drawer on phones. */
export function ImportConfirm({
    cancelLabel,
    children,
    confirmLabel,
    description,
    onClose,
    onConfirm,
    onOpenChange,
    open,
    title,
    trigger,
}: ConfirmProps & { trigger?: ReactElement }) {
    const phone = usePhoneDialog();
    const copy = useIntlayer("dashboard-import");
    const { capture, restore } = useOpener();
    if (phone) {
        return (
            <Drawer
                onOpenChange={(next) => {
                    onOpenChange?.(next);
                    if (!next) {
                        onClose();
                    }
                }}
                open={open}
                showSwipeHandle
                swipeDirection="down"
            >
                {trigger ? <DrawerTrigger render={trigger} /> : null}
                <DrawerContent
                    className="app-shell ph-no-capture bg-app-float text-app-ink border-app-rule data-[swipe-direction=down]:rounded-t-app-2xl max-h-[90dvh] [--spacing-app-control:44px]"
                    finalFocus={restore}
                    onFocusCapture={capture}
                    role="alertdialog"
                >
                    <div className="flex shrink-0 items-start gap-2 px-4 pt-1 pb-1">
                        <DrawerTitle className="text-app-title text-app-ink min-w-0 flex-1 text-left leading-6 font-semibold tracking-[-0.01em] wrap-anywhere whitespace-normal">
                            {title}
                        </DrawerTitle>
                        <DrawerClose
                            render={
                                <Button
                                    aria-label={copy.close.value}
                                    className="text-muted-foreground hover:text-app-ink -me-1 shrink-0 max-sm:size-11"
                                    size="icon-sm"
                                    type="button"
                                    variant="ghost"
                                />
                            }
                        >
                            <Glyph icon={Cancel01Icon} size={16} />
                        </DrawerClose>
                    </div>
                    <div className="@container flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-4 pt-1 pb-2">
                        <p className="text-app-body text-app-ink text-wrap">{description}</p>
                        {children}
                    </div>
                    <div className="flex shrink-0 items-center justify-between gap-2 px-4 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] [&_button]:min-h-11">
                        <Button onClick={onClose} type="button" variant="ghost">
                            {cancelLabel}
                        </Button>
                        <Button onClick={onConfirm} type="button" variant="destructive">
                            {confirmLabel}
                        </Button>
                    </div>
                </DrawerContent>
            </Drawer>
        );
    }
    return (
        <AlertDialog
            onOpenChange={(next) => {
                onOpenChange?.(next);
                if (!next) {
                    onClose();
                }
            }}
            open={open}
        >
            {trigger ? <AlertDialogTrigger render={trigger} /> : null}
            <AlertDialogContent className={DESKTOP_CONFIRM} finalFocus={restore} onFocusCapture={capture}>
                <AlertDialogHeader className="gap-2 px-6 pt-5 pb-2">
                    <AlertDialogTitle className="text-app-title text-app-ink leading-6 font-semibold tracking-[-0.01em] wrap-anywhere whitespace-normal">
                        {title}
                    </AlertDialogTitle>
                    <AlertDialogDescription className="text-app-body text-app-ink text-wrap">
                        {description}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                {children ? <div className="px-6">{children}</div> : null}
                <AlertDialogFooter className="mt-3 flex flex-row justify-end gap-2 px-6 py-4">
                    <AlertDialogCancel onClick={onClose} variant="ghost">
                        {cancelLabel}
                    </AlertDialogCancel>
                    <AlertDialogAction onClick={onConfirm} variant="destructive">
                        {confirmLabel}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
