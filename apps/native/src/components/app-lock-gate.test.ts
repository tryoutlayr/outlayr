// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import * as Effect from "effect/Effect";
import * as Atom from "effect/reactivity/Atom";
import { useSyncExternalStore } from "react";
import { beforeEach, expect, test, vi } from "vite-plus/test";

import type { Unlock } from "@/lib/app-lock";
import { createCommand } from "@/state/atom-command";

import { AppLockGate, useAppLockOpen } from "./app-lock-gate";

const phone = vi.hoisted(() => {
    const ignore: (unlock: Unlock) => void = () => undefined;
    const quiet: () => void = () => undefined;
    return { answer: ignore, asked: 0, enabled: true, leave: 1, left: quiet };
});

vi.mock("@/contexts/display-settings-context", () => ({ useSetting: () => phone.enabled }));
vi.mock("@/i18n/context", () => ({ useTranslation: () => (key: string) => key }));
vi.mock("@/theme/use-colors", () => ({ useColors: () => ({}) }));
vi.mock("@/theme/use-is-dark", () => ({ useIsDark: () => false }));
vi.mock("@/components/text", () => ({ Text: () => null }));
vi.mock("@hugeicons/react-native", () => ({ HugeiconsIcon: () => null }));
vi.mock("@/lib/app-lock-enforceable", () => ({ lockEnforceableAtom: () => Atom.make(Effect.succeed(true)) }));
vi.mock("@/state/cloud-commands", () => ({
    requestUnlockCommand: createCommand({
        execute: () =>
            Effect.promise(
                () =>
                    new Promise<Unlock>((resolve) => {
                        phone.asked += 1;
                        phone.answer = resolve;
                    })
            ),
        label: "app-lock:request-unlock",
    }),
}));
vi.mock("@/lib/privacy-cover", () => ({
    currentLeave: () => phone.leave,
    PrivacyLock: () => null,
    privacyCover: { update: () => undefined },
    useLeave: () =>
        useSyncExternalStore(
            (listener) => {
                phone.left = listener;
                return () => undefined;
            },
            () => phone.leave
        ),
}));

beforeEach(() => {
    phone.asked = 0;
    phone.enabled = true;
    phone.leave = 1;
});

const goAway = () =>
    act(async () => {
        phone.leave += 1;
        phone.left();
    });
const unlockFor = (leave: number) => act(async () => phone.answer({ leave, success: true }));

async function openGate() {
    const gate = await act(async () => renderHook(useAppLockOpen, { wrapper: AppLockGate }));
    return gate;
}

test("an unlock the phone answers after the person left again does not open the ledger", async () => {
    const gate = await openGate();
    expect(gate.result.current).toBe(false);
    await unlockFor(1);
    expect(gate.result.current).toBe(true);

    await goAway();
    await goAway();
    await unlockFor(2);
    expect(gate.result.current).toBe(false);
});

test("turning the lock on after trips made with it off does not ask a second time", async () => {
    phone.enabled = false;
    const gate = await openGate();
    await goAway();

    phone.enabled = true;
    await act(async () => gate.rerender());
    expect(gate.result.current).toBe(true);
    expect(phone.asked).toBe(0);

    await goAway();
    expect(gate.result.current).toBe(false);
});
