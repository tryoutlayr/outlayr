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
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from "@/components/ui/drawer";
import { cn } from "@/lib/utils";

import { usePhoneDialog } from "../budgets/dialogs/shell";

export { usePhoneDialog } from "../budgets/dialogs/shell";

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

interface ShellProps {
    children: ReactNode;
    finalFocus?: () => HTMLElement | null | boolean;
    footer: ReactNode;
    footerLead?: ReactNode;
    onClose: () => void;
    onExited?: () => void;
    open: boolean;
    title: ReactNode;
}

// Schedule forms restore focus to the surviving row after a write, even when the menu opener is gone.
function RecurringDialog({
    alert,
    children,
    finalFocus,
    footer,
    footerLead,
    onClose,
    onExited,
    open,
    title,
}: ShellProps & { alert: boolean }) {
    const { capture, restore } = useOpener();
    const phone = usePhoneDialog();
    const copy = useIntlayer("dashboard-recurring-dialogs");
    const controls = {
        onOpenChange: (next: boolean) => {
            if (!next) {
                onClose();
            }
        },
        onOpenChangeComplete: (next: boolean) => {
            if (!next) {
                onExited?.();
            }
        },
        open,
    };
    const focus = { finalFocus: finalFocus ?? restore, inert: !open, onFocusCapture: capture };
    const DesktopTitle = alert ? AlertDialogTitle : DialogTitle;
    const Title = phone ? DrawerTitle : DesktopTitle;
    const Description = phone ? DrawerDescription : AlertDialogDescription;
    const body = (
        <>
            <div className={cn("flex shrink-0 items-start gap-2 pb-2", phone ? "px-4 pt-1" : "px-5 pt-5")}>
                <Title className="text-app-title text-app-ink min-w-0 flex-1 text-left leading-6 font-semibold tracking-[-0.01em] wrap-anywhere whitespace-normal">
                    {title}
                </Title>
                {alert ? null : (
                    <Button
                        aria-label={copy.actions.close.value}
                        className="text-muted-foreground hover:text-app-ink -me-1 shrink-0"
                        onClick={onClose}
                        size="icon-sm"
                        type="button"
                        variant="ghost"
                    >
                        <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={2} />
                    </Button>
                )}
            </div>
            <div
                className={cn(
                    "[&_[data-slot=input-group]]:h-app-control @container flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto pt-1 pb-2",
                    phone ? "px-4" : "px-5"
                )}
            >
                {alert ? (
                    <Description className="text-app-body text-app-ink flex flex-col gap-2 text-wrap">
                        {children}
                    </Description>
                ) : (
                    children
                )}
            </div>
            <div
                className={cn(
                    "flex shrink-0 items-center justify-end gap-2",
                    phone
                        ? "px-4 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] [&>*]:min-h-11 [&>*]:min-w-0 [&>*]:flex-1"
                        : "flex-wrap px-5 pt-2 pb-4"
                )}
            >
                {footerLead ? <div className="me-auto flex min-w-0 items-center">{footerLead}</div> : null}
                {footer}
            </div>
        </>
    );
    if (phone) {
        return (
            <Drawer {...controls} showSwipeHandle swipeDirection="down">
                <DrawerContent
                    {...focus}
                    role={alert ? "alertdialog" : "dialog"}
                    className="app-shell ph-no-capture bg-app-float text-app-ink border-app-rule data-[swipe-direction=down]:rounded-t-app-2xl max-h-[90dvh] [--spacing-app-control:44px]"
                >
                    {body}
                </DrawerContent>
            </Drawer>
        );
    }
    const desktop =
        "app-shell ph-no-capture bg-app-group text-app-ink border-app-rule rounded-app-2xl flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden border p-0 shadow-(--shadow-app-dialog) [--spacing-app-control:36px]";
    if (alert) {
        return (
            <AlertDialog {...controls}>
                <AlertDialogContent {...focus} className={cn(desktop, "sm:max-w-[448px]")}>
                    {body}
                </AlertDialogContent>
            </AlertDialog>
        );
    }
    return (
        <Dialog {...controls}>
            <DialogContent {...focus} className={cn(desktop, "w-[512px] sm:max-w-[512px]")} showCloseButton={false}>
                {body}
            </DialogContent>
        </Dialog>
    );
}

export function FormShell(props: ShellProps) {
    return <RecurringDialog {...props} alert={false} />;
}

export function ConfirmShell(props: ShellProps) {
    return <RecurringDialog {...props} alert />;
}
