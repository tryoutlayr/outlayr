import type { ReactElement } from "react";

export interface TileParams {
    /** The tile the page flies out of and back into (Android). Absent when the page was opened any other way. */
    tile?: string;
}

/**
 * Wraps the page in a route file that a `TileLink` opens. It cannot be a `screenLayout`: the router lets only what is
 * inside a page hold back its removal, and Android's page flies home before it leaves the stack.
 */
export function TilePage({ children }: { children: ReactElement }): ReactElement {
    return children;
}
