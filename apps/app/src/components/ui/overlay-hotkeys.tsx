import { HotkeysProvider } from "@tanstack/react-hotkeys";
import { useId } from "react";
import type { ReactNode } from "react";

/** An open overlay takes the keys: page hotkeys pause until it closes, and hotkeys inside it stay live. */
export function OverlayHotkeys({ children }: { children: ReactNode }) {
    const scope = useId();
    return (
        <HotkeysProvider exclusive scope={scope}>
            {children}
        </HotkeysProvider>
    );
}
