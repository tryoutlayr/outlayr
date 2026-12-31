import { useSyncExternalStore } from "react";

/*
 * Skips no-op writes (uniwind restyles everything on each `updateCSSVariables`) and keys `MaterialHost`'s Compose
 * `Host`, which reads the wallpaper palette only while composing. The seed travels with it, so Compose never takes a
 * new accent before the theme fade has covered the screen.
 */

interface AppliedScheme {
    revision: number;
    seedColor: string | undefined;
}

let current: AppliedScheme = { revision: 0, seedColor: undefined };
let applied = "";
const listeners = new Set<() => void>();

/** `signature` is any string that changes exactly when the scheme does. */
export function applyMaterialScheme(signature: string, seedColor: string | undefined, write: () => void): void {
    if (signature === applied) {
        return;
    }
    write();
    applied = signature;
    current = { revision: current.revision + 1, seedColor };
    for (const listener of listeners) {
        listener();
    }
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

const currentScheme = () => current;

export function useAppliedScheme(): AppliedScheme {
    return useSyncExternalStore(subscribe, currentScheme);
}
