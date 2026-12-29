import { useEventListener } from "@/lib/lifecycle";

const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

const settled = () => {
    for (const listener of listeners) {
        listener();
    }
};

/** Spread on the Log's list, for a header row that must know when it is back on screen. */
export const LOG_SCROLL_PROPS = {
    onMomentumScrollEnd: settled,
    onScrollEndDrag: settled,
    onScrollToTop: settled,
};

export function useLogScrollSettled(listener: () => void) {
    useEventListener(subscribe, listener);
}
