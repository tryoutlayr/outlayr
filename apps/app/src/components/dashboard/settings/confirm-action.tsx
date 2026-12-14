import { AlertDialog } from "panelui-web/alert-dialog";
import { useRef } from "react";
import type { ReactNode } from "react";

import { AlertDialogContent } from "@/components/ui/alert-dialog-content";

interface Copy {
    action: ReactNode;
    body: ReactNode;
    cancel: ReactNode;
    title: ReactNode;
}

function ConfirmBody({ action, body, cancel, onConfirm, title }: Copy & { onConfirm: () => Promise<void> | void }) {
    // Mounted per opening, so a double click runs the action once and the next opening can run it again.
    const fired = useRef(false);
    return (
        <>
            <AlertDialog.Title>{title}</AlertDialog.Title>
            <AlertDialog.Description className="text-wrap">{body}</AlertDialog.Description>
            <AlertDialog.Footer className="max-sm:grid max-sm:gap-2">
                {/* First in the footer, so the dialog focuses the safe answer and Enter on opening runs nothing.
                    No autoFocus: it lands before the dialog notes the launcher, and focus would not return. */}
                <AlertDialog.Cancel className="text-foreground">{cancel}</AlertDialog.Cancel>
                <AlertDialog.Action
                    onClick={() => {
                        if (!fired.current) {
                            fired.current = true;
                            onConfirm();
                        }
                    }}
                >
                    {action}
                </AlertDialog.Action>
            </AlertDialog.Footer>
        </>
    );
}

/** A confirmation in front of an action that can't be taken back from here. */
export function ConfirmAction({
    onClose,
    onConfirm,
    open,
    ...copy
}: Copy & { onClose: () => void; onConfirm: () => Promise<void> | void; open: boolean }) {
    return (
        <AlertDialog onOpenChange={(next) => next || onClose()} open={open}>
            <AlertDialogContent className="max-w-[448px]">
                <ConfirmBody {...copy} onConfirm={onConfirm} />
            </AlertDialogContent>
        </AlertDialog>
    );
}
