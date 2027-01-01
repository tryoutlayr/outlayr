import { useIsFocused, useNavigation } from "expo-router";
import type { Href, NativeStackNavigationProp } from "expo-router";
import { useRef } from "react";

import { useOnChange } from "@/lib/lifecycle";
import { usePageRouter } from "@/navigation/page-router";
import type { PageParams } from "@/navigation/page-router";
import { useWindowSplit } from "@/navigation/wide-split";

import { isPanePath, paneTarget } from "./pane-pages";
import type { PanePage } from "./settings-pane";

type Navigation = NativeStackNavigationProp<Record<string, PageParams | undefined>>;

interface PageHandover {
    /** The pane's pages to carry over the home. Empty when nobody picked one. */
    leaving: readonly PanePage[];
    /** The pages that were over the home, none when the last one was closed there. */
    onArrive: (pages: readonly Omit<PanePage, "key">[]) => void;
}

/**
 * Keeps the open page open when a fold, a turn or a resize changes the layout. On a narrow screen the pages are routes
 * over the tabs, and on a wide one the pane holds them.
 */
export function usePageHandover({ leaving, onArrive }: PageHandover): void {
    const router = usePageRouter();
    const wide = useWindowSplit();
    const focused = useIsFocused();
    const own = useNavigation<Navigation>();
    /** The pane's pages went to the stack, where the user may have closed them since. */
    const handed = useRef(false);

    // Focus too: a fold under a sheet or on another tab waits until Settings is back on screen.
    useOnChange([wide, focused], (_, [wasWide]) => {
        if (!wide) {
            if (focused && !handed.current) {
                for (const { params, path } of leaving) {
                    if (isPanePath(path)) {
                        // SAFETY: the page opened in the pane at this same path, with these params.
                        router.push({ params, pathname: path } as Href);
                    }
                }
                handed.current = true;
            }
            return;
        }
        if (focused) {
            if (handed.current) {
                handed.current = false;
                onArrive([]);
            }
            return;
        }
        const tabs = own.getParent();
        const root = tabs?.getParent<Navigation>();
        const tab = tabs?.getState();
        // A page a link opens over the wide layout stays there.
        if (wasWide || root === undefined || tab?.routes[tab.index]?.state?.key !== own.getState().key) {
            return;
        }
        const over = root
            .getState()
            .routes.slice(1)
            .map(({ name, params }) => {
                const path = `/${name.replace(/\/index$/u, "")}`;
                // What an area's route carries is how it was opened: from its tile, or from a search.
                return { params: paneTarget(path)?.area === path ? undefined : params, path };
            });
        // A sheet, or anything else the pane cannot hold, stays where it is with the pages under it.
        if (over.length > 0 && over.every(({ path }) => isPanePath(path))) {
            handed.current = false;
            onArrive(over);
            root.popToTop();
        }
    });
}
