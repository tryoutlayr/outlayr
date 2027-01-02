import { useIsFocused, useSegments } from "expo-router";
import { useRef } from "react";

import type { BalancesView } from "@/domain/balances";
import type { ToolId } from "@/domain/explore";
import type { Runway } from "@/domain/runway";
import { useMirror } from "@/lib/lifecycle";
import { posthog } from "@/lib/posthog";

function tabName(route: string) {
    switch (route) {
        case "(transactions)": {
            return "log";
        }
        case "(runway)": {
            return "runway";
        }
        case "balances":
        case "insights": {
            return route;
        }
        default: {
            return undefined;
        }
    }
}

export function trackTabPress(route: string) {
    const tab = tabName(route);
    if (tab) {
        posthog?.capture("tab_tapped", { tab });
    }
}

export function tabListeners({ route }: { route: { name: string } }) {
    return {
        tabPress: ({ data }: { data: { isPrevented: boolean } }) => {
            if (!data.isPrevented) {
                trackTabPress(route.name);
            }
        },
    };
}

const ONBOARDING_STEPS = {
    ai: "ai",
    analytics: "analytics",
    "auto-log": "auto_log",
    bank: "bank",
    "bank-link": "bank_link",
    "bank-link-failed": "bank_link",
    "bank-linked": "bank_linked",
    email: "email",
    "first-entry": "first_entry",
    goal: "goal",
    import: "import",
    index: "welcome",
    money: "money",
    plan: "loading",
    priorities: "priorities",
    pro: "paywall",
    reminder: "reminder",
    scan: "scan",
    spend: "spend",
    subscriptions: "subscriptions",
    voice: "voice",
} as const;

type OnboardingRoute = keyof typeof ONBOARDING_STEPS;

function isOnboardingRoute(route: string): route is OnboardingRoute {
    return Object.hasOwn(ONBOARDING_STEPS, route);
}

/** The funnel's steps for every arm; guides and the import's inner screens fold into their step. */
export function onboardingStep(screen: string) {
    const [group, route = "index"] = screen.split("/");
    return group === "onboarding" && isOnboardingRoute(route) ? ONBOARDING_STEPS[route] : undefined;
}

export function useScreenTracking() {
    const screen = useSegments().join("/");
    const previous = useRef<string | null>(null);
    useMirror([screen], () => {
        if (!screen || screen === previous.current) {
            return;
        }
        posthog?.screen(screen);
        const step = onboardingStep(screen);
        if (step !== undefined && step !== onboardingStep(previous.current ?? "")) {
            posthog?.capture("onboarding_step_viewed", { step });
        }
        if (screen === "(tabs)/(runway)/runway") {
            const [group, route] = previous.current?.split("/") ?? [];
            const source = group === "(tabs)" && route ? tabName(route) : undefined;
            posthog?.capture("runway_opened", { source: source ?? (previous.current ? "other" : "initial") });
        }
        previous.current = screen;
    });
}

export function trackExploreItem(item: ToolId, source: "pin" | "directory" | "for_you" | "search" | "gear") {
    posthog?.capture("explore_item_opened", { item, source });
}

// Both views share the same screen name, even when someone switches between them.
export function useBalancesTracking(view: BalancesView) {
    const focused = useIsFocused();
    useMirror([focused, view], () => {
        if (focused) {
            posthog?.capture("balances_viewed", { item: view === "accounts" ? "accounts" : "budgets" });
        }
    });
}

/** Says whether people reach a projection or stop at the setup or bills-only view. */
export function useRunwayTracking(status: Runway["status"]) {
    const focused = useIsFocused();
    useMirror([focused, status], () => {
        if (focused) {
            posthog?.capture("runway_viewed", { item: status });
        }
    });
}
