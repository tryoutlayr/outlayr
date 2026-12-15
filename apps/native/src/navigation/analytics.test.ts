// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vite-plus/test";

import { useExploreSections } from "@/screens/explore/tools";

import { tabListeners, useBalancesTracking, useScreenTracking } from "./analytics";

const { capture, segments, push, focused } = vi.hoisted(() => ({
    capture: vi.fn(),
    focused: vi.fn(() => false),
    segments: ["(tabs)", "(transactions)"],
    push: vi.fn(),
}));

vi.mock("@/lib/posthog", () => ({ posthog: { capture, screen: vi.fn() } }));
vi.mock("expo-router", () => ({
    useIsFocused: focused,
    // A fresh array, as the router returns after a navigation: the compiled hook caches on its identity.
    useSegments: () => [...segments],
    useRouter: () => ({ navigate: vi.fn(), push }),
}));
vi.mock("@/hooks/use-bank-overview", () => ({ useBankEntry: () => ({ shown: false }) }));
vi.mock("@/lib/support-link", () => ({ emailSupport: vi.fn() }));
vi.mock("@/lib/use-purchase-listener", () => ({ usePurchaseListener: () => [{ enabled: false }] }));
vi.mock("@/lib/wallet-shortcut", () => ({ TRIGGERS_IN_SHORTCUTS: false }));
vi.mock("@/screens/explore/preferences", () => ({ useRecordVisit: () => vi.fn() }));

beforeEach(() => {
    capture.mockClear();
});

test("returning to Explore counts as another view without inventing a tab tap", () => {
    const { rerender } = renderHook(useScreenTracking);
    const { tabPress } = tabListeners({ route: { name: "(explore)" } });
    tabPress({ data: { isPrevented: true } });
    tabPress({ data: { isPrevented: false } });
    segments.splice(1, 1, "(explore)", "explore");
    rerender();
    rerender();
    segments[2] = "settings";
    rerender();
    segments[2] = "explore";
    rerender();
    expect(capture.mock.calls).toStrictEqual([
        ["tab_tapped", { tab: "explore" }],
        ["explore_opened", { source: "log" }],
        ["explore_opened", { source: "explore" }],
    ]);
});

test("preloaded Balances views stay out of feature usage until visible", () => {
    const { rerender } = renderHook(useBalancesTracking, { initialProps: "accounts" });
    rerender("categories");
    focused.mockReturnValue(true);
    rerender("categories");
    rerender("accounts");
    expect(capture.mock.calls).toStrictEqual([
        ["balances_viewed", { item: "budgets" }],
        ["balances_viewed", { item: "accounts" }],
    ]);
});

test("tool attribution excludes search text and keeps the suggested subscriptions destination", () => {
    const { result, rerender } = renderHook(useExploreSections, { initialProps: "   " });
    const tools = () => result.current.flatMap((section) => section.tools);
    tools()
        .find((tool) => tool.id === "accounts")
        ?.open();
    tools()
        .find((tool) => tool.id === "budgets")
        ?.open("pin");
    tools()
        .find((tool) => tool.id === "subscriptions")
        ?.open("for_you");
    expect(push).toHaveBeenCalledWith("/subscriptions/suggested");
    rerender("ExPor");
    tools()
        .find((tool) => tool.id === "export")
        ?.open();
    expect(capture.mock.calls).toStrictEqual([
        ["explore_item_opened", { item: "accounts", source: "directory" }],
        ["explore_item_opened", { item: "budgets", source: "pin" }],
        ["explore_item_opened", { item: "subscriptions", source: "for_you" }],
        ["explore_item_opened", { item: "export", source: "search" }],
    ]);
});
