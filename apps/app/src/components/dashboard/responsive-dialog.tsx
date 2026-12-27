import type { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { ReactNode } from "react";

import {
    AlertDialog,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from "@/components/ui/drawer";
import { flowInside } from "@/components/ui/flow-motion";
import { cn } from "@/lib/utils";

import { useOpener, usePhoneDialog } from "./budgets/dialogs/shell";

const DESKTOP =
    "app-shell ph-no-capture bg-app-group text-app-ink border-app-rule rounded-app-2xl flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden border p-0 shadow-(--shadow-app-dialog) [--spacing-app-control:36px]";

const TABBED = cn(
    "app-shell ph-no-capture bg-app-group text-app-ink border-app-rule @container fixed top-[68px] left-1/2 z-50 flex max-h-[calc(100dvh-5.5rem)] w-[636px] max-w-[calc(100%-2rem)] -translate-x-1/2 translate-y-0 flex-col gap-0 overflow-hidden rounded-[18px] border p-0 shadow-(--shadow-app-dialog) sm:max-w-[636px]",
    "transition-[opacity,scale] duration-(--duration-app-dissolve) ease-(--ease-app-dissolve) data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-starting-style:scale-[0.98] data-starting-style:opacity-0 motion-reduce:transition-none"
);

interface ResponsiveDialogProps {
    alert?: boolean;
    children?: ReactNode;
    closeLabel: string;
    description?: ReactNode;
    finalFocus?: () => HTMLElement | null | boolean;
    footer: ReactNode;
    footerAlign?: "stretch" | "end";
    footerLead?: ReactNode;
    headerAction?: ReactNode;
    inert?: boolean;
    initialFocus?: DialogPrimitive.Popup.Props["initialFocus"];
    layout?: "panel" | "actions" | "tabbed";
    bodyClassName?: string;
    note?: ReactNode;
    onClose: () => void;
    onExited?: () => void;
    open: boolean;
    opener?: "alert-dialog-content" | "combobox-content";
    confirming?: boolean;
    title: ReactNode;
}

export function ResponsiveDialog({
    alert = false,
    bodyClassName,
    children,
    closeLabel,
    description,
    finalFocus,
    footer,
    footerAlign = "stretch",
    footerLead,
    headerAction,
    inert,
    initialFocus,
    layout = "panel",
    note,
    onClose,
    onExited,
    open,
    opener,
    confirming,
    title,
}: ResponsiveDialogProps) {
    const { capture, restore } = useOpener(opener);
    const phone = usePhoneDialog();
    const asking = alert || confirming;
    const resolvedRole = asking ? "alertdialog" : "dialog";
    const actions = layout === "actions";
    const tabbed = layout === "tabbed";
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
    const focus = {
        finalFocus: finalFocus ?? restore,
        initialFocus,
        inert,
        onFocusCapture: capture,
    };
    const DesktopTitle = alert ? AlertDialogTitle : DialogTitle;
    const Title = phone ? DrawerTitle : DesktopTitle;
    let Description = DialogDescription;
    if (phone) {
        Description = DrawerDescription;
    } else if (alert) {
        Description = AlertDialogDescription;
    }

    const mobileFooter =
        footerAlign === "end"
            ? "flex-wrap px-4 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] [&_button]:min-h-11 [&>*]:min-w-0"
            : "px-4 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] [&>*]:min-h-11 [&>*]:min-w-0 [&>*]:flex-1";
    const body = tabbed ? (
        <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex h-[54px] shrink-0 items-center gap-2 px-[17px] @min-[32rem]:h-[60px] @min-[32rem]:px-7">
                <Title className="text-app-title text-app-ink min-w-0 flex-1 text-left leading-6 font-semibold tracking-[-0.01em]">
                    {title}
                </Title>
                <Button
                    aria-label={closeLabel}
                    className="text-app-muted hover:text-app-ink -me-1.5 size-9 shrink-0 @min-[32rem]:size-8"
                    onClick={onClose}
                    size="icon-sm"
                    type="button"
                    variant="ghost"
                >
                    <HugeiconsIcon icon={Cancel01Icon} size={18} strokeWidth={1.8} />
                </Button>
            </div>
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain" ref={flowInside}>
                {children}
            </div>
            <footer
                className={cn(
                    "border-app-rule bg-app-band flex shrink-0 items-center justify-end gap-2 border-t px-[17px]",
                    "pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] @min-[32rem]:px-7 @min-[32rem]:pt-3.5 @min-[32rem]:pb-3.5",
                    "[&_button]:h-11 [&_button]:min-w-0 [&_button]:rounded-[8px] [&_button]:px-4 [&_button]:text-[15px] [&_button]:font-[550]",
                    "@min-[32rem]:[&_button]:text-app-body @min-[32rem]:[&_button]:h-[38px] @min-[32rem]:[&_button]:px-4"
                )}
            >
                {footer}
            </footer>
        </div>
    ) : (
        <>
            <div className={cn("flex shrink-0 items-start gap-2 pb-2", phone ? "px-4 pt-1" : "px-5 pt-5")}>
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <Title className="text-app-title text-app-ink flex min-w-0 flex-wrap items-baseline gap-x-3 text-left leading-6 font-semibold tracking-[-0.01em] wrap-anywhere whitespace-normal">
                        <span className="min-w-0">{title}</span>
                        {note ? (
                            <span className="text-app-label text-muted-foreground font-normal tracking-normal">
                                {note}
                            </span>
                        ) : null}
                    </Title>
                    {description ? (
                        <Description className="text-app-body text-app-ink text-wrap">{description}</Description>
                    ) : null}
                </div>
                {asking ? null : (
                    <div className="flex shrink-0 items-center gap-1">
                        {phone ? headerAction : null}
                        <Button
                            aria-label={closeLabel}
                            className={cn(
                                "text-muted-foreground hover:text-app-ink -me-1 shrink-0",
                                phone && actions && "bg-app-fill size-8 rounded-full",
                                footerAlign === "end" && "text-app-muted"
                            )}
                            onClick={onClose}
                            size="icon-sm"
                            type="button"
                            variant="ghost"
                        >
                            <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={2} />
                        </Button>
                    </div>
                )}
            </div>
            <div
                className={cn(
                    "@container flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto pt-1 pb-2",
                    phone ? "px-4" : "px-5",
                    !phone && actions && "gap-4",
                    bodyClassName
                )}
                ref={flowInside}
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
                    phone ? mobileFooter : "flex-wrap px-5 pt-2 pb-4"
                )}
            >
                {footerLead && !(phone && actions) ? (
                    <div className="me-auto flex min-w-0 items-center">{footerLead}</div>
                ) : null}
                {footer}
            </div>
        </>
    );
    if (phone) {
        return (
            <Drawer {...controls} showSwipeHandle swipeDirection="down">
                <DrawerContent
                    {...focus}
                    role={resolvedRole}
                    className={
                        tabbed
                            ? "app-shell ph-no-capture bg-app-group text-app-ink border-app-rule @container rounded-t-[18px] border-0 [--spacing-app-control:44px]"
                            : "app-shell ph-no-capture bg-app-float text-app-ink border-app-rule data-[swipe-direction=down]:rounded-t-app-2xl max-h-[90dvh] [--spacing-app-control:44px]"
                    }
                    style={
                        tabbed ? { height: "calc(100dvh - 5.25rem)", maxHeight: "calc(100dvh - 5.25rem)" } : undefined
                    }
                >
                    {body}
                </DrawerContent>
            </Drawer>
        );
    }
    if (alert) {
        return (
            <AlertDialog {...controls}>
                <AlertDialogContent {...focus} className={cn(DESKTOP, "sm:max-w-[448px]")}>
                    {body}
                </AlertDialogContent>
            </AlertDialog>
        );
    }
    return (
        <Dialog {...controls}>
            <DialogContent
                {...focus}
                className={tabbed ? TABBED : cn(DESKTOP, "w-[512px] sm:max-w-[512px]")}
                role={resolvedRole}
                showCloseButton={false}
            >
                {body}
            </DialogContent>
        </Dialog>
    );
}
