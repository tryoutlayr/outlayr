import { useSyncExternalStore } from "react";

export type OpenOriChat =
    /** Nothing picked: the chat screen loads the last one, then names it here with `show`. */
    { readonly kind: "latest" } | { readonly kind: "new" } | { readonly kind: "chat"; readonly threadId: string };

const LATEST: OpenOriChat = { kind: "latest" };
const NEW: OpenOriChat = { kind: "new" };

let open: OpenOriChat = LATEST;
const listeners = new Set<() => void>();

function write(next: OpenOriChat) {
    open = next;
    for (const listener of listeners) {
        listener();
    }
}

/**
 * Which chat the chat screen shows. A store rather than a route param, because deleting the open chat changes the
 * screen behind the list while the list stays up. A change never ends a reply: those finish on the server.
 */
export const openOriChat = {
    get: () => open,
    /** On the chat screen's unmount, so the next visit or account starts from its own last chat. */
    reset: () => write(LATEST),
    show(threadId: string) {
        if (open.kind !== "chat" || open.threadId !== threadId) {
            write({ kind: "chat", threadId });
        }
    },
    startNew: () => write(NEW),
    subscribe(listener: () => void) {
        listeners.add(listener);
        return () => {
            listeners.delete(listener);
        };
    },
};

export function useOpenOriChat(): OpenOriChat {
    return useSyncExternalStore(openOriChat.subscribe, openOriChat.get, openOriChat.get);
}
