import { useAtomValue } from "@effect/atom-react/Hooks";
import * as Atom from "effect/reactivity/Atom";
import { useState } from "react";

import { appAtomRegistry } from "./atom-registry";

/** True while the first run's steps are being put back, so the root can hide the stack until they are. */
export const onboardingReopeningAtom = Atom.make(false).pipe(Atom.keepAlive, Atom.withLabel("onboarding:reopening"));

/**
 * True for what mounted while the steps were being put back. The person already saw it arrive, so it starts where
 * its entrance ends. Read once: what mounts later in the same step arrives as usual.
 */
export function useReopened(): boolean {
    const [reopened] = useState(() => appAtomRegistry.get(onboardingReopeningAtom));
    return reopened;
}

/**
 * True while the steps are being put back. What mounts then takes no `entering`. Reanimated's `skipEntering` is
 * not enough: a render that lands before iOS mounts the view brings the entrance back.
 */
export function useReopening(): boolean {
    return useAtomValue(onboardingReopeningAtom);
}
