import { useState } from "react";

interface ShowMore {
    shown: number;
    revealed: number | null;
    pending: boolean;
}

export function useShowMore(page: number) {
    const [state, setState] = useState<ShowMore>({ pending: false, revealed: null, shown: page });
    // One focus per click: rows shift as the list filters or syncs, and a lasting ref would grab whichever lands here.
    const focusOnce = (node: HTMLElement | null) => {
        if (node) {
            node.focus();
            setState((current) => ({ ...current, pending: false }));
        }
    };
    return {
        more: () => setState((current) => ({ pending: true, revealed: current.shown, shown: current.shown + page })),
        reset: () => setState({ pending: false, revealed: null, shown: page }),
        // The last click removes the button that held focus, so the keyboard would land on the page instead.
        rowProps: (index: number) =>
            index === state.revealed ? { ref: state.pending ? focusOnce : undefined, tabIndex: -1 } : {},
        shown: state.shown,
    };
}
