import { createContext, use } from "react";

/** Set by `SettingsCard`: the rows inside draw for a rounded card instead of the full-width ruled list. */
export const CardRowsContext = createContext(false);

export function useInCard(): boolean {
    return use(CardRowsContext);
}
