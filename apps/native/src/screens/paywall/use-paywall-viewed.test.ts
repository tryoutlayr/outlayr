// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vite-plus/test";

import type { PaywallViewProperties } from "./analytics";
import { usePaywallViewed } from "./use-paywall-viewed";

const { capture, focus } = vi.hoisted(() => ({ capture: vi.fn(), focus: { count: 0 } }));

vi.mock("@/lib/posthog", () => ({ posthog: { capture } }));
vi.mock("expo-router", async () => {
    const { useEffect } = await import("react");
    return { useFocusEffect: (effect: () => void) => useEffect(effect, [effect, focus.count]) };
});

const LOADING: PaywallViewProperties = {
    country_code: "US",
    default_selected_period: "annual",
    default_selected_tier: "pro",
    eligible_for_banking: true,
    mode: "buy",
    offering_id: null,
    trial_days: null,
};
const LOADED: PaywallViewProperties = { ...LOADING, offering_id: "annual_trial_14d", trial_days: 14 };

beforeEach(() => {
    capture.mockClear();
    focus.count = 0;
});

test("counts one view per focus, however often the paywall renders as plans load and tiers change", () => {
    const { rerender } = renderHook((properties) => usePaywallViewed("onboarding", undefined, properties), {
        initialProps: LOADING,
    });
    // The second render after a change is the one that sees the new values through the ref.
    rerender(LOADED);
    rerender({ ...LOADED });
    rerender({ ...LOADED, default_selected_tier: "pro_banking" });
    rerender({ ...LOADED });

    expect(capture.mock.calls).toStrictEqual([["paywall_viewed", { ...LOADING, trigger: "onboarding" }]]);

    focus.count += 1;
    rerender({ ...LOADED });

    expect(capture).toHaveBeenCalledTimes(2);
    expect(capture).toHaveBeenLastCalledWith("paywall_viewed", { ...LOADED, trigger: "onboarding" });
});
