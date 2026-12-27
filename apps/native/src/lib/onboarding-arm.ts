import type { OnboardingArm } from "@/domain/onboarding-arm";
import { researchClient } from "@/lib/posthog";

export const ONBOARDING_FLAG = "onboarding-short-flow";
/** The Ori redesign. Missing in PostHog, off or unanswered all read as off. */
export const ORI_ONBOARDING_FLAG = "onboarding-ori-redesign";

/** The welcome screen waits this long for a first launch's flags before falling back to the current flow. */
const WAIT_MS = 2500;
const POLL_MS = 100;

export interface ArmChoice {
    arm: OnboardingArm;
    /** False when the flag never answered: the install runs the current flow outside the experiment. */
    enrolled: boolean;
}

const OUTSIDE: ArmChoice = { arm: "current", enrolled: false };

function variantArm(value: string | boolean | undefined): OnboardingArm | null {
    if (value === "test") {
        return "short";
    }
    return value === "control" ? "current" : null;
}

function readVariant() {
    return variantArm(researchClient()?.getFeatureFlag(ONBOARDING_FLAG, { sendFeatureFlagEvent: false }));
}

function redesignOn() {
    return researchClient()?.getFeatureFlag(ORI_ONBOARDING_FLAG, { sendFeatureFlagEvent: false }) === true;
}

/**
 * A first launch has no cached flags, so this waits for the client (it starts after the device choices load) and
 * its first flag response. Only an answered flag counts as enrolled, and only then is exposure recorded.
 */
export function chooseOnboardingArm(signal: AbortSignal): Promise<ArmChoice> {
    return new Promise((resolve) => {
        const deadline = Date.now() + WAIT_MS;
        let unsubscribe: (() => void) | undefined;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const settle = (choice: ArmChoice) => {
            clearTimeout(timer);
            unsubscribe?.();
            signal.removeEventListener("abort", abort);
            resolve(choice);
        };
        const abort = () => settle(OUTSIDE);
        const answer = () => {
            // Read before the experiment and without exposure, so a redesigned install never counts in either arm.
            if (redesignOn()) {
                researchClient()?.register({ onboarding_flow: "ori" });
                settle({ arm: "ori", enrolled: false });
                return true;
            }
            const arm = readVariant();
            if (arm === null) {
                return false;
            }
            const client = researchClient();
            client?.getFeatureFlag(ONBOARDING_FLAG, { sendFeatureFlagEvent: true });
            client?.register({ onboarding_flow: arm });
            settle({ arm, enrolled: true });
            return true;
        };
        const poll = () => {
            if (answer()) {
                return;
            }
            const client = researchClient();
            if (client && unsubscribe === undefined) {
                unsubscribe = client.onFeatureFlags(() => {
                    if (!answer()) {
                        settle(OUTSIDE);
                    }
                });
            }
            if (Date.now() >= deadline) {
                settle(OUTSIDE);
                return;
            }
            timer = setTimeout(poll, POLL_MS);
        };
        if (signal.aborted) {
            resolve(OUTSIDE);
            return;
        }
        signal.addEventListener("abort", abort);
        poll();
    });
}
