import { useMatches } from "@tanstack/react-router";

import { useViewport } from "@/lib/viewport";

export function useWide() {
    return useViewport({ atLeast: 64 });
}

// 80rem, the width the docked aside hides below (`max-xl`), so the two always agree.
const DOCKED = "(min-width: 80rem)";

/** The live answer, for a callback that runs during hydration, while `useDocked` still holds the server's. */
export const dockedNow = () => window.matchMedia(DOCKED).matches;

/** Where an entry opens beside the list instead of over it. */
export function useDocked() {
    return useViewport({ atLeast: 80 });
}

/** Where the findings panel opens beside the list instead of over it, from 90rem. */
export function useInsightsDocked() {
    return useViewport({ atLeast: 90 });
}

/** Phones summarise every tab on one overview at `/insights`; each other tab opens as its own screen. */
export function useInsightsLayout() {
    // The URL can advance before Reports and Breakdown have the active match their search hooks read.
    const tab = useMatches({ select: (matches) => matches.at(-1)?.pathname.split("/")[2] ?? "" });
    const phone = useViewport({ below: 48 });
    return { aggregate: phone && tab === "", phone, tab };
}
