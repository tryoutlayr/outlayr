import * as Atom from "effect/reactivity/Atom";

/** True while the first run's steps are being put back, so the root can hide the stack until they are. */
export const onboardingReopeningAtom = Atom.make(false).pipe(Atom.keepAlive, Atom.withLabel("onboarding:reopening"));
