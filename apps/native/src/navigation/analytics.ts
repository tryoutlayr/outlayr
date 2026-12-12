import { useIsFocused, useSegments } from "expo-router";
import { useRef } from "react";

import type { BalancesView } from "@/domain/balances";
import type { ToolId } from "@/domain/explore";
import { useMirror } from "@/lib/lifecycle";
import { posthog } from "@/lib/posthog";

function tabName(route: string) {
    switch (route) {
        case "(transactions)": {
            return "log";
        }
        case "(explore)": {
            return "explore";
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

export function tabListeners({ route }: { route: { name: string } }) {
    return {
        tabPress: ({ data }: { data: { isPrevented: boolean } }) => {
            const tab = tabName(route.name);
            if (tab && !data.isPrevented) {
                posthog?.capture("tab_tapped", { tab });
            }
        },
    };
}

export function useScreenTracking() {
    const screen = useSegments().join("/");
    const previous = useRef<string | null>(null);
    useMirror([screen], () => {
        if (!screen || screen === previous.current) {
            return;
        }
        posthog?.screen(screen);
        if (screen === "(tabs)/(explore)/explore") {
            const [group, route] = previous.current?.split("/") ?? [];
            const source = group === "(tabs)" && route ? tabName(route) : undefined;
            posthog?.capture("explore_opened", { source: source ?? (previous.current ? "other" : "initial") });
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
