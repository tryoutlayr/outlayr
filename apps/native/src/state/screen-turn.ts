import { useAtomValue } from "@effect/atom-react/Hooks";
import * as Atom from "effect/reactivity/Atom";

import { useWhen } from "@/lib/lifecycle";

import { appAtomRegistry } from "./atom-registry";

type ScreenTurn = "free-sync" | "friend-reward" | "notice" | "payment-alerts" | "product-news" | "tour" | "update";

// Past the sheet's own close and the tour's fade: UIKit drops whatever is presented while either is still leaving.
const LEAVE_MS = 600;

/** What opened by itself over the tabs, kept until it has left the screen. */
const screenTurnAtom = Atom.make<ScreenTurn | null>(null).pipe(Atom.keepAlive, Atom.withLabel("screen:turn"));

// Counted, since the next tab's tour can take the turn before the last tab's gives it back.
let holds = 0;
let leaving: ReturnType<typeof setTimeout> | undefined;

function take(who: ScreenTurn): boolean {
    const holder = appAtomRegistry.get(screenTurnAtom);
    if (holder !== null && holder !== who) {
        return false;
    }
    clearTimeout(leaving);
    holds += 1;
    appAtomRegistry.set(screenTurnAtom, who);
    return true;
}

function leave(): void {
    holds -= 1;
    if (holds === 0) {
        leaving = setTimeout(() => appAtomRegistry.set(screenTurnAtom, null), LEAVE_MS);
    }
}

/** Something else opened by itself and is still on screen, or `who` would have to wait for it. */
export function useScreenTaken(who?: ScreenTurn): boolean {
    const holder = useAtomValue(screenTurnAtom);
    return holder !== null && holder !== who;
}

/**
 * Whether `who` may be on screen now. The first to ask keeps the turn until it stops asking, so the tour and the
 * sheets that open by themselves never meet: on iOS the second one is dropped, and a dropped tour blocks every tap.
 */
export function useScreenTurn(who: ScreenTurn, wants: boolean): boolean {
    const holder = useAtomValue(screenTurnAtom);
    useWhen(wants && (holder === null || holder === who), () => (take(who) ? leave : undefined));
    return wants && holder === who;
}
