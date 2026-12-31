import { HotkeysProvider } from "@tanstack/react-hotkeys";
import { useId } from "react";
import type { ReactNode } from "react";

/** The scope of the key that opens the palette. */
export const PALETTE_SCOPE = "palette";

/**
 * An open overlay takes the keys: page hotkeys pause until it closes, and hotkeys inside it stay live. With `palette`
 * the palette still opens over it.
 */
export function OverlayHotkeys({ children, palette = false }: { children: ReactNode; palette?: boolean }) {
    const scope = useId();
    return (
        <HotkeysProvider exclusive={palette ? { allow: [PALETTE_SCOPE] } : true} scope={scope}>
            {children}
        </HotkeysProvider>
    );
}
