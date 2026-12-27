import { describe, expect, it, vi } from "vite-plus/test";

import { chooseOnboardingArm, ONBOARDING_FLAG, ORI_ONBOARDING_FLAG } from "./onboarding-arm";

const flags = vi.hoisted(() => ({ exposed: [] as string[], values: {} as Record<string, string | boolean> }));

vi.mock("@/lib/posthog", () => ({
    researchClient: () => ({
        getFeatureFlag: (key: string, { sendFeatureFlagEvent }: { sendFeatureFlagEvent: boolean }) => {
            if (sendFeatureFlagEvent) {
                flags.exposed.push(key);
            }
            return flags.values[key];
        },
        onFeatureFlags: () => () => {},
        register: () => {},
    }),
}));

const choose = (values: typeof flags.values) => {
    flags.values = values;
    flags.exposed = [];
    return chooseOnboardingArm(new AbortController().signal);
};

describe("chooseOnboardingArm", () => {
    it("keeps a redesigned install out of the live experiment", async () => {
        const choice = await choose({ [ONBOARDING_FLAG]: "test", [ORI_ONBOARDING_FLAG]: true });

        expect(choice).toStrictEqual({ arm: "ori", enrolled: false });
        expect(flags.exposed).toStrictEqual([]);
    });

    it("leaves the experiment as it was while the redesign flag is missing or off", async () => {
        await expect(choose({ [ONBOARDING_FLAG]: "test" })).resolves.toStrictEqual({ arm: "short", enrolled: true });
        expect(flags.exposed).toStrictEqual([ONBOARDING_FLAG]);

        const off = await choose({ [ONBOARDING_FLAG]: "control", [ORI_ONBOARDING_FLAG]: false });
        expect(off).toStrictEqual({ arm: "current", enrolled: true });
        expect(flags.exposed).toStrictEqual([ONBOARDING_FLAG]);
    });
});
