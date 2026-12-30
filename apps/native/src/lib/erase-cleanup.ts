const listeners = new Set<() => void>();

/** A pull can bring an erase from another device while the app stays open, and no foreground follows it. */
export function requestEraseCleanup(): void {
    for (const listener of listeners) {
        listener();
    }
}

export function subscribeEraseCleanup(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}
