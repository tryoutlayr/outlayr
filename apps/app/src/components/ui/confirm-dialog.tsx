import type { AlertDialogTone } from "panelui-web/alert-dialog";
import { useRef, useState } from "react";
import type { ReactNode } from "react";

import { Button } from "./button";
import { DialogFrame } from "./dialog";

interface ConfirmDialogProps {
    action: ReactNode;
    /** The body says why the action is off. */
    blocked?: boolean;
    actionClassName?: string;
    body: ReactNode;
    bodyClassName?: string;
    cancel: ReactNode;
    /** A returned promise keeps the dialog open and busy until it settles, and open after a rejection. */
    onAction: (() => void) | (() => Promise<void>);
    onOpenChange: (open: boolean) => void;
    open: boolean;
    title: ReactNode;
    titleClassName?: string;
    tone?: AlertDialogTone;
}

export function useConfirmAction(
    onAction: ConfirmDialogProps["onAction"],
    onOpenChange: ConfirmDialogProps["onOpenChange"]
) {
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
    return { act, busy };
}

export function ConfirmDialog({
    action,
    blocked = false,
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
}: ConfirmDialogProps) {
    const cancelButton = useRef<HTMLButtonElement>(null);
    const { act, busy } = useConfirmAction(onAction, onOpenChange);
    return (
        <DialogFrame
            description={body}
            descriptionClassName={bodyClassName}
            footer={
                <>
                    <Button
                        disabled={busy}
                        onClick={() => onOpenChange(false)}
                        ref={cancelButton}
                        type="button"
                        variant="secondary"
                    >
                        {cancel}
                    </Button>
                    <Button
                        aria-busy={busy || undefined}
                        className={actionClassName}
                        disabled={busy || blocked}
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
