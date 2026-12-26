import { useAtomValue } from "@effect/atom-react/Hooks";
import * as Atom from "effect/reactivity/Atom";
import { useRoute } from "expo-router";
import { useNavigationState } from "expo-router/react-navigation";

import type { AddRow } from "@/components/use-log-add-menu";
import { useMirror, useOnUnmount } from "@/lib/lifecycle";
import { appAtomRegistry } from "@/state/atom-registry";

export interface AddSection {
    id: string;
    rows: readonly AddRow[];
    title?: string;
}

/** What the button beside the tab bar adds: the Log keypad, the entry menu, or the screen's own things. */
export type AddMenu = "keypad" | "log" | { label: string; sections: readonly AddSection[] };

const addMenusAtom = Atom.make<ReadonlyMap<string, AddMenu>>(new Map()).pipe(
    Atom.keepAlive,
    Atom.withLabel("navigation:add-menus")
);

function setAddMenu(routeKey: string, menu: AddMenu | null) {
    const next = new Map(appAtomRegistry.get(addMenusAtom));
    if (menu === null) {
        next.delete(routeKey);
    } else {
        next.set(routeKey, menu);
    }
    appAtomRegistry.set(addMenusAtom, next);
}

/** Shows the button on this screen. A screen in a tab that never calls it has no button. */
export function useAddMenu(menu: AddMenu | null) {
    const routeKey = useRoute().key;
    useMirror([routeKey, menu], () => {
        setAddMenu(routeKey, menu);
        return undefined;
    });
    useOnUnmount(() => setAddMenu(routeKey, null));
}

/**
 * The menu of the screen on top of the open tab. Read from the tabs' own state, not from focus: a sheet over the tabs
 * takes focus from the screen under it, and the button must not leave when its own menu opens one.
 */
export function useOpenAddMenu(): AddMenu | null {
    const menus = useAtomValue(addMenusAtom);
    const routeKey = useNavigationState((root) => {
        const tabs = root.routes.find((route) => route.name === "(tabs)")?.state;
        const tab = tabs?.routes[tabs.index ?? 0];
        return tab?.state?.routes[tab.state.index ?? 0]?.key;
    });
    return (routeKey === undefined ? undefined : menus.get(routeKey)) ?? null;
}
