import { useAtomValue } from "@effect/atom-react/Hooks";
import * as Atom from "effect/reactivity/Atom";
import { useRoute } from "expo-router";

import { useMirror } from "@/lib/lifecycle";
import { appAtomRegistry } from "@/state/atom-registry";

const hiddenRoutesAtom = Atom.make<ReadonlySet<string>>(new Set<string>()).pipe(
    Atom.keepAlive,
    Atom.withLabel("navigation:hidden-tab-chrome")
);

function setHidden(routeKey: string, hidden: boolean) {
    const current = appAtomRegistry.get(hiddenRoutesAtom);
    if (hidden === current.has(routeKey)) {
        return;
    }
    const next = new Set(current);
    if (hidden) {
        next.add(routeKey);
    } else {
        next.delete(routeKey);
    }
    appAtomRegistry.set(hiddenRoutesAtom, next);
}

/** Hides the tab bar and add button while `hidden` and this screen stays mounted. */
export function useHideTabChrome(hidden: boolean) {
    const routeKey = useRoute().key;
    useMirror([routeKey, hidden], () => {
        setHidden(routeKey, hidden);
        return () => setHidden(routeKey, false);
    });
}

export function useTabChromeHidden(): boolean {
    return useAtomValue(hiddenRoutesAtom).size > 0;
}
