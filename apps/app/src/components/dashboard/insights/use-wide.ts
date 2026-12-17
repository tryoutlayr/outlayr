import { useMatches } from "@tanstack/react-router";

import { useViewport } from "@/lib/viewport";

export function useWide() {
    return useViewport({ atLeast: 64 });
}

/** Where an entry opens beside the list instead of over it. */
export function useDocked() {
    return useViewport({ atLeast: 80 });
}

/** The active Insights tab and whether the shell is on its phone layout. */
export function useInsightsLayout() {
    // The URL can advance before Reports and Breakdown have the active match their search hooks read.
    const tab = useMatches({ select: (matches) => matches.at(-1)?.pathname.split("/")[2] ?? "" });
    const phone = useViewport({ below: 48 });
    return { phone, tab };
}
