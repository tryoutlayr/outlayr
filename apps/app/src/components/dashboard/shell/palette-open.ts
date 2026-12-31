import { useSyncExternalStore } from "react";

interface Opening {
    /** The page it opens on, else the first one. */
    at: string | null;
    open: boolean;
}

const CLOSED: Opening = { at: null, open: false };
let state = CLOSED;
let typed = "";
let stopTyping: (() => void) | null = null;
const listeners = new Set<() => void>();

const typesText = (event: KeyboardEvent) =>
    event.key.length === 1 &&
    ((!event.ctrlKey && !event.altKey && !event.metaKey) || event.getModifierState("AltGraph"));

// The palette's code may still be loading, and its field takes the focus a moment after it draws.
function typeAhead() {
    const events = new AbortController();
    window.addEventListener(
        "keydown",
        (event) => {
            if (typesText(event)) {
                typed += event.key;
            } else if (event.key === "Backspace") {
                typed = typed.slice(0, -1);
            } else if (event.key !== "Enter") {
                return;
            }
            event.preventDefault();
            event.stopPropagation();
        },
        { capture: true, signal: events.signal }
    );
    return () => events.abort();
}

/** Ends the typing ahead, once the field has the focus, and gives what was typed until then. */
export function takeTyped() {
    const text = typed;
    typed = "";
    stopTyping?.();
    stopTyping = null;
    return text;
}

export function setPaletteOpen(open: boolean, at: string | null = null) {
    if (open !== state.open) {
        takeTyped();
        stopTyping = open ? typeAhead() : null;
    }
    state = open ? { at, open } : CLOSED;
    for (const listener of listeners) {
        listener();
    }
}

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};

export const usePaletteOpening = () =>
    useSyncExternalStore(
        subscribe,
        () => state,
        () => CLOSED
    );

export const paletteIsOpen = () => state.open;
