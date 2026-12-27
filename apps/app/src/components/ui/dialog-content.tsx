import { Dialog } from "panelui-web/dialog";
import { useRef, useState } from "react";
import type { ComponentProps } from "react";

import { popupMotion } from "@/components/ui/popup-motion";
import { cn } from "@/lib/utils";

import { OverlayHotkeys } from "./overlay-hotkeys";
import "./close-press";

type ContentProps = ComponentProps<typeof Dialog.Content>;

/** Where focus goes once the dialog is gone, read by the popup when it unmounts. */
interface CloseFocus {
    finalFocus?: () => HTMLElement | null;
}

/** Portaled outside the shell, so it carries the shell's tokens itself. */
export function DialogContent({
    children,
    className,
    finalFocus,
    onFocusCapture,
    ...props
}: ContentProps & CloseFocus) {
    const popupRef = useRef<HTMLDivElement | null>(null);
    // Keyed by popup, not cleared on unmount: StrictMode's extra ref cleanup would drop it.
    const [opener, setOpener] = useState<{ popup: HTMLElement; from: HTMLElement } | null>(null);
    const [trackPopup] = useState(() => (popup: HTMLDivElement | null) => {
        popupRef.current = popup;
        if (popup) {
            const stop =
                Object.hasOwn(popup.dataset, "open") || Object.hasOwn(popup.dataset, "startingStyle")
                    ? popupMotion(popup)
                    : undefined;
            setOpener((current) => (current && current.popup !== popup ? null : current));
            return () => {
                popupRef.current = null;
                stop?.();
            };
        }
    });
    const restore = () => {
        if (!opener?.from.isConnected) {
            return null;
        }
        const active = document.activeElement;
        const left = active === document.body || opener.popup.contains(active) || active?.closest("[data-closed]");
        // `false` keeps Base UI's guard: focus that moved to another surface stays there.
        return left ? opener.from : false;
    };
    const focus = { finalFocus: finalFocus ?? (opener ? restore : undefined) };
    return (
        <Dialog.Content
            className={cn("app-shell ph-no-capture", className)}
            blur={false}
            {...focus}
            onFocusCapture={(event) => {
                // A child autoFocus or focus ref can fire before Base UI remembers the launcher.
                const from = event.relatedTarget;
                if (
                    !popupRef.current &&
                    !finalFocus &&
                    !props.inline &&
                    !props.ref &&
                    from instanceof HTMLElement &&
                    !event.currentTarget.contains(from)
                ) {
                    setOpener({ popup: event.currentTarget, from });
                }
                onFocusCapture?.(event);
            }}
            ref={trackPopup}
            {...props}
        >
            <OverlayHotkeys>{children}</OverlayHotkeys>
        </Dialog.Content>
    );
}
