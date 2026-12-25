import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Button } from "@/components/ui/button";
import { OverlayHotkeys } from "@/components/ui/overlay-hotkeys";
import { cn } from "@/lib/utils";

export const CLOSE_BUTTON =
    "text-app-muted hover:bg-app-hover hover:text-app-ink focus-visible:ring-app-tint/25 absolute end-4 top-4 z-10 grid size-8 place-items-center rounded-full outline-none transition-colors focus-visible:ring-3";

/** Settings dialogs use one flat footer: ghost cancel and a compact action, at one label size. */
export function SettingsDialogFooter({ children, className }: { children: ReactNode; className?: string }) {
    return (
        <div
            className={cn(
                "border-app-rule [&_[data-slot=button]]:text-app-label flex shrink-0 flex-wrap items-center justify-end gap-2 border-t px-5 py-3.5 [&_[data-slot=button]]:h-9 [&_[data-slot=button]]:px-3 max-sm:[&_[data-slot=button]]:h-11",
                className
            )}
            data-slot="settings-dialog-footer"
        >
            {children}
        </div>
    );
}

interface SettingsDialogFrameProps {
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

/** A Settings dialog as one flat surface with a flat footer, instead of the shared inset frame. */
export function SettingsDialogFrame({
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
}: SettingsDialogFrameProps) {
    const opener = useRef<HTMLElement | null>(null);
    const { close } = useIntlayer("dashboard-shell");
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
        <DialogPrimitive.Root onOpenChange={onOpenChange} onOpenChangeComplete={onOpenChangeComplete} open={open}>
            <DialogPrimitive.Portal>
                <DialogPrimitive.Backdrop
                    className="fixed inset-0 isolate z-50 bg-[color-mix(in_srgb,var(--color-app-scrim)_20%,transparent)] transition-opacity duration-(--duration-app-dissolve) ease-(--ease-app-dissolve) data-ending-style:opacity-0 data-ending-style:duration-(--duration-app-press) data-ending-style:ease-(--ease-app-exit) data-starting-style:opacity-0 motion-reduce:transition-none"
                    data-slot="dialog-overlay"
                />
                <DialogPrimitive.Popup
                    className={cn(
                        "app-shell ph-no-capture text-app-ink bg-app-group border-app-rule rounded-app-2xl fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[448px] max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden border shadow-(--shadow-app-dialog) outline-hidden transition-[opacity,translate,scale] duration-(--duration-app-dissolve) ease-(--ease-app-dissolve) data-ending-style:translate-y-2 data-ending-style:scale-[.97] data-ending-style:opacity-0 data-ending-style:duration-(--duration-app-press) data-ending-style:ease-(--ease-app-exit) data-starting-style:translate-y-2 data-starting-style:scale-[.97] data-starting-style:opacity-0 motion-reduce:transition-none",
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
                    <OverlayHotkeys>
                        <div className={cn("flex min-h-0 flex-1 flex-col", panelClassName)}>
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
                                        className={cn("text-app-muted text-app-body", descriptionClassName)}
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
                            >
                                {children}
                            </div>
                        </div>
                        {footer ? <SettingsDialogFooter>{footer}</SettingsDialogFooter> : null}
                        {showCloseButton ? (
                            <DialogPrimitive.Close aria-label={close.value} className={CLOSE_BUTTON} type="button">
                                <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={2} />
                            </DialogPrimitive.Close>
                        ) : null}
                    </OverlayHotkeys>
                </DialogPrimitive.Popup>
            </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
    );
}

interface SettingsConfirmDialogProps {
    action: ReactNode;
    actionClassName?: string;
    body: ReactNode;
    bodyClassName?: string;
    cancel: ReactNode;
    onAction: (() => void) | (() => Promise<void>);
    onOpenChange: (open: boolean) => void;
    open: boolean;
    title: ReactNode;
    titleClassName?: string;
    tone?: "destructive" | "neutral";
}

/** The Settings confirmation: flat footer, Cancel focused first, and focus back on the trigger. */
export function SettingsConfirmDialog({
    action,
    actionClassName,
    body,
    bodyClassName,
    cancel,
    onAction,
    onOpenChange,
    open,
    title,
    titleClassName,
    tone,
}: SettingsConfirmDialogProps) {
    const cancelButton = useRef<HTMLButtonElement>(null);
    const [busy, setBusy] = useState(false);
    const act = () => {
        const result = onAction();
        if (!(result instanceof Promise)) {
            onOpenChange(false);
            return;
        }
        setBusy(true);
        result
            .then(() => {
                setBusy(false);
                onOpenChange(false);
            })
            .catch(() => setBusy(false));
    };
    return (
        <SettingsDialogFrame
            description={body}
            descriptionClassName={bodyClassName}
            footer={
                <>
                    <Button
                        disabled={busy}
                        onClick={() => onOpenChange(false)}
                        ref={cancelButton}
                        type="button"
                        variant="ghost"
                    >
                        {cancel}
                    </Button>
                    <Button
                        aria-busy={busy || undefined}
                        className={actionClassName}
                        disabled={busy}
                        onClick={act}
                        type="button"
                        variant={tone === "destructive" ? "destructive" : "default"}
                    >
                        {action}
                    </Button>
                </>
            }
            initialFocus={cancelButton}
            onOpenChange={(next) => (busy ? undefined : onOpenChange(next))}
            open={open}
            role="alertdialog"
            showCloseButton={false}
            title={title}
            titleClassName={titleClassName}
        />
    );
}
