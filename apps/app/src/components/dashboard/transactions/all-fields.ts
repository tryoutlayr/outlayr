import { useMirror } from "@outlayr/shared/lifecycle";
import { useState, useSyncExternalStore } from "react";

let asked: string | null = null;
const listeners = new Set<() => void>();

/** Opens every field of an entry, now if it is on screen, else once the page being opened shows it. */
export function askAllFields(id: string | null) {
    asked = id;
    for (const listener of listeners) {
        listener();
    }
}

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};

/** Whether the entry shown has all its fields open. Another entry starts closed. */
export function useAllFields(id: string | null) {
    const wanted = useSyncExternalStore(
        subscribe,
        () => asked,
        () => null
    );
    const [shown, setShown] = useState({ all: false, id });
    if (shown.id !== id) {
        setShown({ all: false, id });
    }
    useMirror([wanted, id], () => {
        if (wanted !== null && wanted === id) {
            setShown({ all: true, id });
            askAllFields(null);
        }
        return undefined;
    });
    return [shown.all && shown.id === id, (all: boolean) => setShown({ all, id })] as const;
}
