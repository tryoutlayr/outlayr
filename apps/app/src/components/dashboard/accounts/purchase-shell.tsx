import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useRef } from "react";
import type { FocusEvent, ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import { cn } from "@/lib/utils";

import { usePhoneDialog } from "../budgets/dialogs/shell";

const drawerRole = "dialog" as const;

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

export function PurchaseShell({
    children,
    finalFocus,
    footer,
    footerLead,
    headerAction,
    note,
    onClose,
    onExited,
    open,
    title,
}: {
    children: ReactNode;
    finalFocus?: () => HTMLElement | null | boolean;
    footer: ReactNode;
    footerLead?: ReactNode;
    headerAction?: ReactNode;
    note?: ReactNode;
    onClose: () => void;
    onExited?: () => void;
    open: boolean;
    title: ReactNode;
}) {
    const { capture, restore } = useOpener();
    const phone = usePhoneDialog();
    const copy = useIntlayer("dashboard-purchase");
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
    const Title = phone ? DrawerTitle : DialogTitle;
    const body = (
        <>
            <div className={cn("flex shrink-0 items-start gap-2 pb-2", phone ? "px-4 pt-1" : "px-5 pt-5")}>
                <Title className="text-app-title text-app-ink flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 text-left leading-6 font-semibold tracking-[-0.01em] wrap-anywhere whitespace-normal">
                    <span>{title}</span>
                    {note ? (
                        <span className="text-app-label text-muted-foreground font-normal tracking-normal">{note}</span>
                    ) : null}
                </Title>
                <div className="flex shrink-0 items-center gap-1">
                    {phone ? headerAction : null}
                    <Button
                        aria-label={copy.close.value}
                        className={cn(
                            "text-muted-foreground hover:text-app-ink -me-1 shrink-0",
                            phone && "bg-app-fill size-8 rounded-full"
                        )}
                        onClick={onClose}
                        size="icon-sm"
                        type="button"
                        variant="ghost"
                    >
                        <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={2} />
                    </Button>
                </div>
            </div>
            <div
                className={cn(
                    "@container flex min-h-0 flex-1 flex-col overflow-y-auto pt-1 pb-2",
                    phone ? "gap-3.5 px-4" : "gap-4 px-5"
                )}
            >
                {children}
            </div>
            {phone ? (
                <div className="flex shrink-0 items-center gap-2 px-4 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] [&>*]:min-h-11 [&>*]:min-w-0 [&>*]:flex-1">
                    {footer}
                </div>
            ) : (
                <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 px-5 pt-2 pb-4">
                    {footerLead ? <div className="me-auto flex min-w-0 items-center">{footerLead}</div> : null}
                    {footer}
                </div>
            )}
        </>
    );
    if (phone) {
        return (
            <Drawer {...controls} showSwipeHandle swipeDirection="down">
                <DrawerContent
                    {...focus}
                    role={drawerRole}
                    className="app-shell ph-no-capture bg-app-float text-app-ink border-app-rule data-[swipe-direction=down]:rounded-t-app-2xl max-h-[90dvh] [--spacing-app-control:44px]"
                >
                    {body}
                </DrawerContent>
            </Drawer>
        );
    }
    return (
        <Dialog {...controls}>
            <DialogContent
                {...focus}
                className="app-shell ph-no-capture bg-app-group text-app-ink border-app-rule rounded-app-2xl flex max-h-[calc(100dvh-2rem)] w-[512px] flex-col gap-0 overflow-hidden border p-0 shadow-(--shadow-app-dialog) [--spacing-app-control:36px] sm:max-w-[512px]"
                showCloseButton={false}
            >
                {body}
            </DialogContent>
        </Dialog>
    );
}
