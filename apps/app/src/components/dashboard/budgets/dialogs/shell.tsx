import type { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useRef } from "react";
import type { FocusEvent, ReactNode } from "react";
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
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
    Drawer,
    DrawerClose,
    DrawerContent,
    DrawerDescription,
    DrawerHeader,
    DrawerTitle,
} from "@/components/ui/drawer";
import { flowInside } from "@/components/ui/flow-motion";
import { cn } from "@/lib/utils";
import { useViewport } from "@/lib/viewport";

const CLOSE = "text-muted-foreground hover:text-app-ink -me-1 shrink-0";

const WIDTHS = {
    sm: "w-[448px] sm:max-w-[448px]",
    md: "w-[480px] sm:max-w-[480px]",
    lg: "w-[598px] sm:max-w-[598px]",
} as const;

export function usePhoneDialog() {
    return useViewport({ below: 40 });
}

export function useOpener(extra?: "alert-dialog-content" | "combobox-content") {
    const surfaces = "[data-slot=dialog-content], [data-slot=drawer-popup]";
    const opener = useRef<HTMLElement | null>(null);
    const restore = () => {
        const from = opener.current;
        opener.current = null;
        if (!from?.isConnected) {
            return null;
        }
        const active = document.activeElement;
        // `false` keeps Base UI's guard: focus that moved to another surface stays there.
        return active === document.body || active?.closest(extra ? `${surfaces}, [data-slot=${extra}]` : surfaces)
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
    children?: ReactNode;
    description?: ReactNode;
    footer: ReactNode;
    footerLead?: ReactNode;
    headerExtra?: ReactNode;
    initialFocus?: DialogPrimitive.Popup.Props["initialFocus"];
    onClose: () => void;
    onExited?: () => void;
    open: boolean;
    showCloseButton?: boolean;
    size?: keyof typeof WIDTHS;
    title: ReactNode;
}

function CloseButton({ className, onClose }: { className?: string; onClose: () => void }) {
    const copy = useIntlayer("dashboard-budgets").form;
    return (
        <Button
            aria-label={copy.close.value}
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

function ShellFooter({ children, lead }: { children: ReactNode; lead?: ReactNode }) {
    return (
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 px-5 pt-2 pb-4">
            {lead ? <div className="me-auto flex min-w-0 items-center">{lead}</div> : null}
            {children}
        </div>
    );
}

/** Flat desktop dialog in the app's shadcn surface; phones use the same body in a bottom Drawer. */
export function DialogShell({
    children,
    description,
    footer,
    footerLead,
    headerExtra,
    initialFocus,
    onClose,
    onExited,
    open,
    showCloseButton = true,
    size = "md",
    title,
}: ShellProps) {
    const { capture, restore } = useOpener();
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
                className={cn(
                    "app-shell ph-no-capture bg-app-group text-app-ink border-app-rule rounded-app-2xl flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden border p-0 shadow-(--shadow-app-dialog)",
                    WIDTHS[size]
                )}
                finalFocus={restore}
                initialFocus={initialFocus}
                onFocusCapture={capture}
                showCloseButton={false}
            >
                <DialogHeader className="flex shrink-0 flex-row items-start gap-2 px-5 pt-5 pb-2 text-left">
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <DialogTitle className="text-app-title text-app-ink leading-6 font-semibold tracking-[-0.01em] [overflow-wrap:anywhere] whitespace-normal">
                            {title}
                        </DialogTitle>
                        {description ? (
                            <DialogDescription className="text-app-body text-app-ink text-wrap">
                                {description}
                            </DialogDescription>
                        ) : null}
                    </div>
                    {showCloseButton ? <CloseButton className={CLOSE} onClose={onClose} /> : null}
                </DialogHeader>
                {headerExtra ? <div className="shrink-0 px-5 pb-2">{headerExtra}</div> : null}
                <div
                    className="@container flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-5 pt-1 pb-2"
                    ref={flowInside}
                >
                    {children}
                </div>
                <ShellFooter lead={footerLead}>{footer}</ShellFooter>
            </DialogContent>
        </Dialog>
    );
}

export function DrawerShell({
    children,
    description,
    footer,
    footerLead,
    headerExtra,
    initialFocus,
    onClose,
    onExited,
    open,
    showCloseButton = true,
    title,
}: ShellProps) {
    const { capture, restore } = useOpener();
    const close = useIntlayer("dashboard-budgets").form.close.value;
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
                finalFocus={restore}
                initialFocus={initialFocus}
                onFocusCapture={capture}
            >
                <div className="flex shrink-0 flex-col gap-2 px-4 pt-1 pb-2">
                    <DrawerHeader className="flex flex-row items-start gap-2 p-0 pt-1 text-left">
                        <div className="flex min-w-0 flex-1 flex-col gap-1">
                            <DrawerTitle className="text-app-title text-app-ink text-left leading-6 font-semibold tracking-[-0.01em] [overflow-wrap:anywhere] whitespace-normal">
                                {title}
                            </DrawerTitle>
                            {description ? (
                                <DrawerDescription className="text-app-body text-app-ink text-wrap">
                                    {description}
                                </DrawerDescription>
                            ) : null}
                        </div>
                        {showCloseButton ? (
                            <DrawerClose
                                render={<Button aria-label={close} size="icon-sm" type="button" variant="ghost" />}
                            >
                                <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={2} />
                            </DrawerClose>
                        ) : null}
                    </DrawerHeader>
                    {headerExtra ? <div>{headerExtra}</div> : null}
                </div>
                <div
                    className="@container flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-4 pt-1 pb-2"
                    ref={flowInside}
                >
                    {children}
                </div>
                <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 px-4 pt-3 pb-5">
                    {footerLead ? <div className="me-auto flex min-w-0 items-center">{footerLead}</div> : null}
                    {footer}
                </div>
            </DrawerContent>
        </Drawer>
    );
}

/** The responsive shell: flat Dialog on desktop, Drawer on phones. */
export function BudgetShell(props: ShellProps) {
    const phone = usePhoneDialog();
    return phone ? <DrawerShell {...props} /> : <DialogShell {...props} />;
}

/** Removal is an AlertDialog on desktop with no close X, and a Drawer on phones. */
export function DeleteShell({
    cancelLabel,
    confirmLabel,
    description,
    onConfirm,
    ...rest
}: Omit<ShellProps, "footer"> & {
    cancelLabel: ReactNode;
    confirmLabel: ReactNode;
    onConfirm: () => void;
}) {
    const phone = usePhoneDialog();
    const { capture, restore } = useOpener();
    if (phone) {
        return (
            <DrawerShell
                {...rest}
                description={description}
                footer={
                    <>
                        <Button className="flex-1" onClick={rest.onClose} type="button" variant="outline">
                            {cancelLabel}
                        </Button>
                        <Button className="flex-1" onClick={onConfirm} type="button" variant="destructive">
                            {confirmLabel}
                        </Button>
                    </>
                }
            />
        );
    }
    return (
        <AlertDialog
            onOpenChange={(next) => {
                if (!next) {
                    rest.onClose();
                }
            }}
            onOpenChangeComplete={(next) => {
                if (!next) {
                    rest.onExited?.();
                }
            }}
            open={rest.open}
        >
            <AlertDialogContent
                className="bg-app-group border-app-rule rounded-app-2xl w-[448px] max-w-[calc(100%-2rem)]"
                finalFocus={restore}
                onFocusCapture={capture}
            >
                <AlertDialogHeader>
                    <AlertDialogTitle className="text-app-title leading-6 font-semibold tracking-[-0.01em]">
                        {rest.title}
                    </AlertDialogTitle>
                    <AlertDialogDescription className="text-app-body text-app-ink text-wrap">
                        {description}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter className="flex flex-row justify-end gap-2">
                    <AlertDialogCancel onClick={rest.onClose} variant="outline">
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
