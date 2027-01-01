import { Redirect, useRouter } from "expo-router";
import type { Href, UnknownInputParams } from "expo-router";
import { createContext, useContext } from "react";

import { useOnMount } from "@/lib/lifecycle";

export type PageParams = UnknownInputParams;

export interface PaneStack {
    /** False on the pane's first page, with nothing to go back to. Does nothing once the page is covered or gone. */
    back: () => boolean;
    /** False for a page the pane does not hold. */
    push: (path: string, params?: PageParams) => boolean;
    /** Puts a page in place of the one on top, or returns to it when it is already under. False as with `push`. */
    replace: (path: string, params?: PageParams) => boolean;
}

export const PaneStackContext = createContext<PaneStack | null>(null);

function pageOf(href: Href): { params?: PageParams; pathname: string } {
    // oxlint-disable-next-line anti-slop/no-runtime-typeof -- `Href` is a path or an object, with nothing else to tell.
    return typeof href === "string" ? { pathname: href } : href;
}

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
        dismissTo: (href: Href, options) => {
            const { params, pathname } = pageOf(href);
            if (!pane.replace(pathname, params)) {
                router.dismissTo(href, options);
            }
        },
        push: (href: Href, options) => {
            const { params, pathname } = pageOf(href);
            if (!pane.push(pathname, params)) {
                router.push(href, options);
            }
        },
        replace: (href: Href, options) => {
            const { params, pathname } = pageOf(href);
            if (!pane.replace(pathname, params)) {
                router.replace(href, options);
            }
        },
    };
}

/** `Redirect` for the same pages. In a pane the router's own would take the tabs away, and the pane with them. */
export function PageRedirect({ href }: { href: Href }) {
    const pane = useContext(PaneStackContext);
    return pane === null ? <Redirect href={href} /> : <PaneRedirect href={href} pane={pane} />;
}

function PaneRedirect({ href, pane }: { href: Href; pane: PaneStack }) {
    useOnMount(() => {
        const { params, pathname } = pageOf(href);
        if (!pane.replace(pathname, params)) {
            pane.back();
        }
        return undefined;
    });
    return null;
}
