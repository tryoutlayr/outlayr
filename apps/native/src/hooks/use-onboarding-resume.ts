import { useNavigation } from "expo-router";
import { CommonActions, useNavigationState } from "expo-router/react-navigation";
import { useRef, useState } from "react";

import { useDatabase } from "@/contexts/local-data-context";
import { useMeta } from "@/data/app-meta";
import { resumablePath } from "@/domain/onboarding-path";
import { useOnChange, useOnMount, useTimers, useWhen } from "@/lib/lifecycle";
import { SILENT } from "@/state/atom-command";
import { appAtomRegistry } from "@/state/atom-registry";
import { setOnboardingPathCommand } from "@/state/onboarding-commands";
import { onboardingReopeningAtom } from "@/state/onboarding-reopen";
import { useAtomAction } from "@/state/use-atom-action";

// The root stack lifts the cover when the step on top has arrived. This bounds the wait if it never says so;
// a slow phone takes seconds to draw the steps back.
const COVERED_MAX_MS = 5000;

/**
 * The welcome screen sits under every step. It saves the open steps and puts them back when it mounts alone: after
 * the app was closed, and after a sign-in drops the stack. False until they are back; the root covers the stack.
 */
export function useOnboardingResume({ ready, fresh }: { ready: boolean; fresh: boolean }): boolean {
    const db = useDatabase();
    const navigation = useNavigation();
    const timers = useTimers();
    const saved = useMeta(db, "onboardingPath");
    // Read once: every later value is this mount's own write.
    const [left] = useState(saved);
    const [settled, setSettled] = useState(fresh || left.length === 0);
    const reopened = useRef<boolean | null>(null);
    const open = useNavigationState((state) => JSON.stringify(resumablePath(state.routes)));
    const save = useAtomAction(setOnboardingPathCommand, {}, SILENT);

    // Left on disk, the last run's steps would reopen on the next launch without a link, under another arm.
    useOnMount(() => {
        if (fresh && left.length > 0) {
            save({ db, path: [] });
        }
        return undefined;
    });

    useWhen(ready && !settled, () => {
        // Decided once: StrictMode replays this, and the second pass only has to cover and lift again.
        if (reopened.current === null) {
            const state = navigation.getState();
            // A build that renamed a step, or a stack something else already pushed onto, starts from the
            // welcome screen.
            reopened.current =
                state !== undefined &&
                state.routes.length === 1 &&
                left.every((step) => state.routeNames.includes(step.name));
            if (state !== undefined && reopened.current) {
                navigation.dispatch(
                    CommonActions.reset({ ...state, index: left.length, routes: [...state.routes, ...left] })
                );
            }
        }
        if (!reopened.current) {
            setSettled(true);
            return undefined;
        }
        appAtomRegistry.set(onboardingReopeningAtom, true);
        const heard = appAtomRegistry.subscribe(onboardingReopeningAtom, (reopening) => {
            if (!reopening) {
                setSettled(true);
            }
        });
        const bound = timers.after(COVERED_MAX_MS, () => appAtomRegistry.set(onboardingReopeningAtom, false));
        return () => {
            heard();
            bound();
            appAtomRegistry.set(onboardingReopeningAtom, false);
        };
    });

    // Every change is written, not only one that differs from `saved`: that read lags a write still on its way.
    useOnChange([open], () => {
        const routes = navigation.getState()?.routes;
        if (routes !== undefined) {
            save({ db, path: resumablePath(routes) });
        }
        return undefined;
    });

    return settled;
}
