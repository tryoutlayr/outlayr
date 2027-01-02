// @vitest-environment jsdom
import { RegistryContext } from "@effect/atom-react/RegistryContext";
import { act, renderHook } from "@testing-library/react";
import { createElement } from "react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { appAtomRegistry } from "./atom-registry";
import { useScreenTurn } from "./screen-turn";

const withRegistry = ({ children }: { children: ReactNode }) =>
    createElement(RegistryContext, { value: appAtomRegistry }, children);

const both = (wants: { sheet: boolean; tour: boolean }) =>
    renderHook(
        ({ sheet, tour }) => ({
            sheet: useScreenTurn("payment-alerts", sheet),
            tour: useScreenTurn("tour", tour),
        }),
        { initialProps: wants, wrapper: withRegistry }
    );

const pass = (ms: number) =>
    act(() => {
        vi.advanceTimersByTime(ms);
    });

describe("useScreenTurn", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("keeps a sheet that is up, and lets the tour in only once it has left", () => {
        const { rerender, result, unmount } = both({ sheet: true, tour: false });
        rerender({ sheet: true, tour: true });
        expect(result.current).toStrictEqual({ sheet: true, tour: false });

        rerender({ sheet: false, tour: true });
        expect(result.current).toStrictEqual({ sheet: false, tour: false });
        pass(600);
        expect(result.current).toStrictEqual({ sheet: false, tour: true });
        unmount();
        pass(600);
    });

    it("keeps the turn while one tour takes it before the last gives it back", () => {
        const { rerender, result, unmount } = renderHook(
            ({ insights, log }) => {
                useScreenTurn("tour", log);
                useScreenTurn("tour", insights);
                return useScreenTurn("payment-alerts", true);
            },
            { initialProps: { insights: false, log: true }, wrapper: withRegistry }
        );
        rerender({ insights: true, log: true });
        rerender({ insights: true, log: false });
        pass(5000);
        expect(result.current).toBe(false);

        rerender({ insights: false, log: false });
        pass(600);
        expect(result.current).toBe(true);
        unmount();
        pass(600);
    });
});
