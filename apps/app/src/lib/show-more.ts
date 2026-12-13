import { useState } from "react";

const focusRow = (node: HTMLElement | null) => node?.focus();

/** A list that shows `page` rows and grows by `page` per click, handing focus to the first row each click reveals. */
export function useShowMore(page: number) {
    const [state, setState] = useState<{ shown: number; revealed: number | null }>({ shown: page, revealed: null });
    return {
        more: () => setState({ revealed: state.shown, shown: state.shown + page }),
        reset: () => setState({ revealed: null, shown: page }),
        // The last click removes the button that held focus, so the keyboard would land on the page instead.
        rowProps: (index: number) => (index === state.revealed ? { ref: focusRow, tabIndex: -1 } : {}),
        shown: state.shown,
    };
}
