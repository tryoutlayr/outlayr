import { useSyncExternalStore } from "react";

import type { FoldedRow } from "../home/rows";
import type { SelectionScopeProps } from "../transactions/selection-scope";
import type { Selection } from "../transactions/selection-writes";

/** The entry a screen has open, whose actions come first in the palette. */
export interface OpenEntry {
    onDelete: () => void;
    row: FoldedRow;
}

/** The checked rows, which Mod+K acts on while there are any. */
export interface CheckedRows extends Selection {
    onDelete: () => void;
    onExport: () => void;
    scope: SelectionScopeProps;
}

interface Claim {
    entry: OpenEntry | null;
    /** A new entry being typed: it closes and then goes, or asks first when that would lose it. */
    leave: ((go: () => void) => void) | null;
    selection: CheckedRows | null;
}

const NONE: Claim = { entry: null, leave: null, selection: null };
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

/** A screen lends the palette what it has open or checked. The last claim holds, and its cleanup releases it. */
export function claimPalette<Key extends keyof Claim>(key: Key, value: NonNullable<Claim[Key]>): () => void {
    publish({ ...claim, [key]: value });
    return () => {
        if (claim[key] === value) {
            publish({ ...claim, [key]: null });
        }
    };
}
