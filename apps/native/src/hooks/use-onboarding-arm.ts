import { useDatabase } from "@/contexts/local-data-context";
import { useMeta } from "@/data/app-meta";
import type { OnboardingArm } from "@/domain/onboarding-arm";
import { useWhen } from "@/lib/lifecycle";
import { chooseOnboardingArm } from "@/lib/onboarding-arm";
import { SILENT } from "@/state/atom-command";
import { setOnboardingArmCommand } from "@/state/onboarding-commands";
import { useAtomAction } from "@/state/use-atom-action";

/**
 * The first-run entry decides the arm once and stores it, so a relaunch mid-flow keeps the same screens.
 * Null while the first launch waits for its flags.
 */
export function useChosenOnboardingArm(): OnboardingArm | null {
    const db = useDatabase();
    const stored = useMeta(db, "onboardingArm");
    const save = useAtomAction(setOnboardingArmCommand, {}, SILENT);
    useWhen(stored === null, () => {
        const controller = new AbortController();
        void chooseOnboardingArm(controller.signal).then(({ arm }) => {
            if (!controller.signal.aborted) {
                save({ arm, db });
            }
        });
        return () => controller.abort();
    });
    return stored;
}

/** Only installs the short arm enrolled get its extras; anyone onboarded before the experiment reads null. */
export function useShortOnboarding(): boolean {
    return useMeta(useDatabase(), "onboardingArm") === "short";
}
