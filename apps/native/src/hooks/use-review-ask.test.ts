// @vitest-environment jsdom
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, renderHook } from "@testing-library/react";
import * as Effect from "effect/Effect";
import { requestReview } from "expo-store-review";
import { AppState } from "react-native";
import type { AppStateStatus } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { Meta } from "@/data/app-meta-core";
import type { Database } from "@/db/client";
import { transactions } from "@/db/schema";
import { migratedDatabase } from "@/db/test-database";

vi.mock("@react-native-async-storage/async-storage", async () => {
    vi.stubGlobal("jest", vi);
    return import("@react-native-async-storage/async-storage/jest/async-storage-mock");
});
vi.mock("@/lib/posthog", () => ({ posthog: { capture: vi.fn() } }));
vi.mock("@/components/app-lock-gate", () => ({ useAppLockOpen: () => true }));
vi.mock("@/components/auth-cover", () => ({ useAuthCovered: () => false }));
vi.mock("expo-router", async () => {
    const { useEffect } = await import("react");
    return { useFocusEffect: (effect: () => (() => void) | undefined) => useEffect(effect, [effect]) };
});
vi.mock("expo-store-review", () => ({
    isAvailableAsync: vi.fn(async () => true),
    requestReview: vi.fn(async () => undefined),
}));

import { useReviewAsk } from "./use-review-ask";

describe("useReviewAsk", () => {
    let db: Database;
    const listeners = new Set<(status: AppStateStatus) => void>();
    const moveTo = (status: AppStateStatus) =>
        act(async () => {
            AppState.currentState = status;
            for (const listener of listeners) {
                listener(status);
            }
        });

    beforeEach(async () => {
        db = migratedDatabase();
        AppState.currentState = "active";
        vi.mocked(requestReview).mockClear();
        await AsyncStorage.clear();
        vi.spyOn(AppState, "addEventListener").mockImplementation((_type, listener) => {
            listeners.add(listener);
            return { remove: () => listeners.delete(listener) };
        });
        const at = new Date(2026, 9, 1, 12);
        await db.insert(transactions).values(
            ["a", "b", "c"].map((id) => ({
                amount: 4.5,
                date: at,
                day: at,
                id,
                income: false,
                month: new Date(2026, 9, 1),
                updatedAt: at,
            }))
        );
        await Effect.runPromise(Meta.set(db, "reviewPending", true));
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    });

    afterEach(() => {
        vi.useRealTimers();
        listeners.clear();
    });

    it.each(["inactive", "background"] as const)("asks on return when the entry settled while %s", async (away) => {
        await renderHook(() => useReviewAsk(db));
        await act(() => vi.advanceTimersByTimeAsync(1000));
        await moveTo(away);
        await act(() => vi.advanceTimersByTimeAsync(5000));
        expect(requestReview).not.toHaveBeenCalled();

        await moveTo("active");
        await act(() => vi.advanceTimersByTimeAsync(2000));

        vi.useRealTimers();
        await vi.waitFor(() => expect(requestReview).toHaveBeenCalledOnce());
    });
});
