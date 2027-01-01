import { createContext, useContext } from "react";

import { useCommitMirror } from "@/lib/lifecycle";

/** Set by `SettingsCard`: the rows inside draw for a rounded card instead of the full-width ruled list. */
export const CardRowsContext = createContext(false);

const noCard = () => undefined;

/** Set by `SettingsCard` to hear of every row that comes or goes, however deep in the page's own wrappers. */
export const CardRowMountContext = createContext<() => (() => void) | undefined>(noCard);

export function useInCard(): boolean {
    useCommitMirror(useContext(CardRowMountContext));
    return useContext(CardRowsContext);
}
