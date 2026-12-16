import type { IconSvgElement } from "@hugeicons/react";
import { useSyncExternalStore } from "react";

export interface PaletteEntryAction {
    destructive?: boolean;
    icon: IconSvgElement;
    key: string;
    label: string;
    onSelect: () => void;
}

export interface PaletteEntry {
    actions: readonly PaletteEntryAction[];
    title: string;
}

interface Claim {
    entry: PaletteEntry | null;
    modK: (() => void) | null;
}

const NONE: Claim = { entry: null, modK: null };
let claim: Claim = NONE;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};

const publish = (next: Claim) => {
    claim = next;
    for (const listener of listeners) {
        listener();
    }
};

export const usePaletteClaim = () =>
    useSyncExternalStore(
        subscribe,
        () => claim,
        () => NONE
    );

/** A screen can scope Mod+K while it is mounted; the last mounted claim owns it, and its cleanup releases it. */
export function claimModK(handler: () => void): () => void {
    publish({ ...claim, modK: handler });
    return () => {
        if (claim.modK === handler) {
            publish({ ...claim, modK: null });
        }
    };
}

/** The open entry contributes its actions to the global palette through the same claim. */
export function claimPaletteEntry(entry: PaletteEntry): () => void {
    publish({ ...claim, entry });
    return () => {
        if (claim.entry === entry) {
            publish({ ...claim, entry: null });
        }
    };
}
