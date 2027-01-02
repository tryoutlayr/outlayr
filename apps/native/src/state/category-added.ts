import * as Atom from "effect/reactivity/Atom";
import type { AtomRegistry } from "effect/reactivity/AtomRegistry";
import { AccessibilityInfo } from "react-native";

interface AddedCategory {
    id: string;
    income: boolean;
    parentId: string | null;
    /** Off for a suggestion, so adding several does not pull the page away from the rest. */
    scroll: boolean;
}

/** The dismissing sheet moves the screen reader's focus, which would cut an earlier announcement off. */
const ANNOUNCE_AFTER_MS = 700;
/** Long enough for the wash to fade, so a page opened later does not play it. */
const FORGET_AFTER_MS = 3000;

/** The category just added, for the page that shows it to point at. */
export const addedCategoryAtom = Atom.make<AddedCategory | null>(null).pipe(
    Atom.keepAlive,
    Atom.withLabel("categories:added")
);

export function pointAtAddedCategory(registry: AtomRegistry, added: AddedCategory, announcement: string) {
    registry.set(addedCategoryAtom, added);
    setTimeout(() => {
        AccessibilityInfo.announceForAccessibilityWithOptions(announcement, { queue: true });
    }, ANNOUNCE_AFTER_MS);
    setTimeout(() => {
        if (registry.get(addedCategoryAtom) === added) {
            registry.set(addedCategoryAtom, null);
        }
    }, FORGET_AFTER_MS);
}
