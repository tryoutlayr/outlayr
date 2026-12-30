// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import * as Effect from "effect/Effect";
import { expect, test, vi } from "vite-plus/test";

import { migratedDatabase } from "@/db/test-database";
import type { PlanWrite } from "@/domain/ori-plan";

import { useOriSaving } from "./use-ori-saving";

const screen = vi.hoisted(() => ({ back: vi.fn(), focused: true }));

vi.mock("expo-router", () => ({
    useNavigation: () => ({ isFocused: () => screen.focused }),
    useRouter: () => ({ back: screen.back }),
}));
vi.mock("@/i18n/context", () => ({ useTranslation: () => (key: string) => key }));
vi.mock("@/lib/use-haptics", () => ({ useHaptics: () => vi.fn() }));
vi.mock("@/lib/notify", () => ({ notifyUndoable: vi.fn() }));
vi.mock("@/lib/notification-denied", () => ({ showDeniedAlert: vi.fn() }));
vi.mock("@/state/settings-flow-commands", () => ({ allowNotificationsCommand: {} }));
vi.mock("@/state/entry-commands", () => ({
    discardStoredPhoto: vi.fn(),
    fromCommand: vi.fn(),
    voidAppFlowCommand: {},
    voidFlowCommand: {},
}));
vi.mock("@/state/entry-save", () => ({ logged: () => (flow: unknown) => flow }));
vi.mock("@/state/ori-money", () => ({ OriGoalUnvalued: class extends Error {} }));
vi.mock("@/state/ori-outcomes", () => ({ dropChanges: () => Effect.void }));
vi.mock("@/state/ori-plan", () => ({
    dressNewAccounts: () => Effect.void,
    readPlanLogos: () => Effect.succeed(new Map()),
    saveOriPlan: () => Effect.succeed({ already: [], changes: [], reported: null, settings: [] }),
    undoOriPlan: () => Effect.void,
}));
vi.mock("@/state/use-atom-command", () => ({
    useAtomCommand: () => (flow: Effect.Effect<void>) => Effect.runPromise(flow),
}));
vi.mock("./kept-scan", () => ({ keptScan: vi.fn() }));

test("saves again after a save that ended while the history was open over the chat", async () => {
    const { result } = renderHook(() =>
        useOriSaving(migratedDatabase(), {
            chat: { threadId: "chat", userId: "ana" },
            locked: false,
            pictureOf: () => null,
            reread: vi.fn(),
            rows: [],
            stays: false,
        })
    );
    screen.focused = false;
    // SAFETY: the save itself is replaced here, and nothing else reads more of the write.
    const write = { do: "removeGoal" } as PlanWrite;
    act(() => result.current.save({ changes: [["one"]], dropped: [], writes: [write] }));
    await waitFor(() => expect(result.current.saving).toBe(false));
    expect(result.current.hold()).toBe(true);
    expect(screen.back).not.toHaveBeenCalled();
});
