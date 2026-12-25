// @vitest-environment jsdom
import { RegistryContext } from "@effect/atom-react/RegistryContext";
import { act, renderHook } from "@testing-library/react";
import { createElement } from "react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vite-plus/test";

import { appAtomRegistry } from "@/state/atom-registry";

vi.mock("expo-router", () => ({ useRoute: () => ({ key: "log" }) }));

import { useHideTabChrome, useTabChromeHidden } from "./tab-chrome";

const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(RegistryContext, { value: appAtomRegistry }, children);

function useProbe(hidden: boolean) {
    useHideTabChrome(hidden);
    return useTabChromeHidden();
}

describe("tab chrome", () => {
    it("restores the tab bar when the hiding screen unmounts", () => {
        const { result, rerender, unmount } = renderHook(({ hidden }) => useProbe(hidden), {
            initialProps: { hidden: true },
            wrapper,
        });
        expect(result.current).toBe(true);

        rerender({ hidden: false });
        expect(result.current).toBe(false);

        rerender({ hidden: true });
        expect(result.current).toBe(true);

        act(() => unmount());
        const probe = renderHook(() => useTabChromeHidden(), { wrapper });
        expect(probe.result.current).toBe(false);
    });
});
