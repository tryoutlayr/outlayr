import * as Schema from "effect/Schema";
import { channel } from "expo-updates";
import { useState } from "react";

import { useDatabase } from "@/contexts/local-data-context";
import { useMeta } from "@/data/app-meta";
import { OnboardingArm } from "@/domain/onboarding-arm";
import { useMirror, useWhen } from "@/lib/lifecycle";
import { chooseOnboardingArm } from "@/lib/onboarding-arm";
import { researchClient } from "@/lib/posthog";
import { SILENT } from "@/state/atom-command";
import { setOnboardingArmCommand } from "@/state/onboarding-commands";
import { useAtomAction } from "@/state/use-atom-action";

const isArm = Schema.is(OnboardingArm);
const TESTING_BUILD = __DEV__ || channel === "preview";

/** Dev and preview builds take `?arm=` so a device replay can reach any arm without the live flags. */
export const forcedArm = (forced?: string): OnboardingArm | null => (TESTING_BUILD && isArm(forced) ? forced : null);

/**
 * The first-run entry decides the arm once and stores it, so a relaunch mid-flow keeps the same screens.
 * Null while the first launch waits for its flags.
 */
export function useChosenOnboardingArm(forced?: string): OnboardingArm | null {
    const db = useDatabase();
    const stored = useMeta(db, "onboardingArm");
    const [unsaved, setUnsaved] = useState(false);
    // The later screens read the stored arm, so an arm that can't be stored runs the current flow, which needs none.
    const save = useAtomAction(setOnboardingArmCommand, { onFailure: () => setUnsaved(true) }, SILENT);
    const override = forcedArm(forced);
    // Once per link: an earlier entry still on the stack holds its own `?arm=`, and two that both insist never settle.
    useMirror([override], () => {
        if (override !== null) {
            // Preview builds report to PostHog, so a forced run must not keep the label of the arm it was dealt.
            researchClient()?.register({ onboarding_flow: "forced" });
            save({ arm: override, db });
        }
        return undefined;
    });
    useWhen(stored === null && override === null, () => {
        const controller = new AbortController();
        void chooseOnboardingArm(controller.signal).then(({ arm }) => {
            if (!controller.signal.aborted) {
                save({ arm, db });
            }
        });
        return () => controller.abort();
    });
    return stored ?? (unsaved ? "current" : null);
}

/** Only installs the short arm enrolled get its extras; anyone onboarded before the experiment reads null. */
export function useShortOnboarding(): boolean {
    return useMeta(useDatabase(), "onboardingArm") === "short";
}

export function useOriOnboarding(): boolean {
    return useMeta(useDatabase(), "onboardingArm") === "ori";
}
