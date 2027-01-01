import { useRouter } from "expo-router";
import type { Href, UnknownInputParams } from "expo-router";
import { createContext, useContext } from "react";

export type PageParams = UnknownInputParams;

export interface PaneStack {
    /** False on the pane's first page, where there is nothing to go back to. */
    back: () => boolean;
    /** False for a page the pane does not hold. */
    push: (path: string, params?: PageParams) => boolean;
}

export const PaneStackContext = createContext<PaneStack | null>(null);

/**
 * The router, for a page that a wide screen can show in a pane. There a push opens in the pane when the pane holds the
 * page, and over the whole screen when it does not, as a sheet does. Anywhere else it is the app's router unchanged.
 */
export function usePageRouter(): ReturnType<typeof useRouter> {
    const router = useRouter();
    const pane = useContext(PaneStackContext);
    if (pane === null) {
        return router;
    }
    return {
        ...router,
        back: () => {
            if (!pane.back()) {
                router.back();
            }
        },
        push: (href: Href, options) => {
            // oxlint-disable-next-line anti-slop/no-runtime-typeof -- `Href` is a path or an object, with nothing else to tell.
            const { params, pathname } = typeof href === "string" ? { params: undefined, pathname: href } : href;
            if (!pane.push(pathname, params)) {
                router.push(href, options);
            }
        },
    };
}
