// @vitest-environment jsdom
import { RegistryContext } from "@effect/atom-react/RegistryContext";
import { act, render } from "@testing-library/react";
import * as mockEffect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import type { ReactNode } from "react";
import { Text } from "react-native";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { unusedDatabase as mockUnusedDatabase } from "@/db/test-database";

const mockDatabase = mockUnusedDatabase();
let mockMeta: Record<string, unknown> = {};
let mockPro = { locked: false, pending: false };
let mockJoined = false;
let mockRegion: string | undefined = "US";
const META_DEFAULTS: Record<string, unknown> = {
    freeSyncOptIn: null,
    freeSyncSheetSeen: false,
    ledgerAdoption: null,
    profileMadeHere: false,
    syncAccountSubject: null,
};

vi.mock("@/contexts/local-data-context", () => ({ useDatabase: () => mockDatabase }));
vi.mock("@/lib/auth-session", () => ({ useAuthSession: () => ({ accountId: "acct-1" }) }));
vi.mock("@/lib/joined-profiles", () => ({ activeLedgerIsJoined: () => mockJoined }));
vi.mock("@/data/live-query", () => ({ useLiveValue: () => null }));
vi.mock("@/data/app-meta", () => ({
    useMeta: (_db: unknown, name: string) => (name in mockMeta ? mockMeta[name] : META_DEFAULTS[name]),
}));
vi.mock("@/hooks/use-pro-locked", () => ({
    useProLocked: () => mockPro.locked,
    useProPending: () => mockPro.pending,
}));
vi.mock("@/hooks/use-region-code", () => ({ useRegionCode: () => mockRegion }));
let mockRelease: () => void = () => undefined;
const mockReconcile = vi.fn(
    () =>
        new Promise<string>((resolve) => {
            mockRelease = () => resolve("settled");
        })
);
vi.mock("@/state/lifecycle-commands", () => ({
    completeAdoptionCommand: {},
    reconcileAdoption: () => mockEffect.promise(() => mockReconcile()),
}));

import { setCloudSession } from "@/lib/convex";
import { appRuntime } from "@/lib/runtime";

import { LedgerAdoptionProvider, useLedgerAdoption } from "./ledger-adoption";
import type { LedgerAdoption } from "./ledger-adoption";

const registry = AtomRegistry.make({ initialValues: [[appRuntime.layer, Layer.empty]] });

function Harness({ children }: { children: ReactNode }) {
    return <RegistryContext value={registry}>{children}</RegistryContext>;
}

let choose: LedgerAdoption["choose"];

function Status() {
    const adoption = useLedgerAdoption();
    ({ choose } = adoption);
    return <Text>{adoption.status}</Text>;
}

const adoption = () => (
    <Harness>
        <LedgerAdoptionProvider>
            <Status />
        </LedgerAdoptionProvider>
    </Harness>
);

describe("ledgerAdoptionProvider", () => {
    beforeEach(() => {
        mockMeta = {};
        mockPro = { locked: false, pending: false };
        mockJoined = false;
        mockRegion = "US";
        mockRelease = () => undefined;
        mockReconcile.mockClear();
    });

    it("opens a profile this phone made for the account while its check still waits for a connection", async () => {
        mockMeta = { profileMadeHere: true, syncAccountSubject: "acct-1" };
        const { getByText } = await render(adoption());
        await act(async () => undefined);

        expect(mockReconcile).toHaveBeenCalledOnce();
        expect(getByText("settled")).toBeTruthy();
    });

    it("keeps a profile made for someone else covered, whatever its check reports", async () => {
        mockMeta = { profileMadeHere: true, syncAccountSubject: "acct-2" };
        mockPro = { locked: true, pending: false };
        mockRegion = "DE";
        mockReconcile.mockResolvedValueOnce("defer");
        const { getByText } = await render(adoption());
        await act(async () => undefined);

        expect(getByText("resolving")).toBeTruthy();
    });

    it("checks again each time the account connects, until a check goes through", async () => {
        mockReconcile.mockResolvedValueOnce("defer").mockResolvedValueOnce("defer");
        await render(adoption());
        await act(async () => undefined);

        for (const _ of [1, 2]) {
            await act(async () => setCloudSession("account", "acct-1"));
            await act(async () => setCloudSession(null));
        }

        expect(mockReconcile).toHaveBeenCalledTimes(3);
    });

    it("checks again when the account connects just before a running check gives up", async () => {
        let giveUp: (outcome: string) => void = () => undefined;
        mockReconcile.mockReturnValueOnce(
            new Promise((resolve) => {
                giveUp = resolve;
            })
        );
        await render(adoption());
        await act(async () => setCloudSession("account", "acct-1"));
        await act(async () => giveUp("defer"));
        await act(async () => setCloudSession(null));

        expect(mockReconcile).toHaveBeenCalledTimes(2);
    });

    it("runs one adoption per account and keeps it resolving until reconciliation reports", async () => {
        const { getByText, rerender } = await render(adoption());
        await act(async () => undefined);
        expect(mockReconcile).toHaveBeenCalledOnce();
        expect(getByText("resolving")).toBeTruthy();

        await rerender(adoption());
        await act(async () => undefined);

        expect(mockReconcile).toHaveBeenCalledOnce();
        expect(getByText("resolving")).toBeTruthy();

        await act(async () => {
            mockRelease();
        });
        expect(getByText("settled")).toBeTruthy();
    });

    it("takes no choice before the check has asked", async () => {
        const { getByText } = await render(adoption());
        await act(async () => choose("keep-local"));

        expect(getByText("resolving")).toBeTruthy();
    });

    it("leaves a free account in an opt-in region alone until it says yes itself, then reconciles", async () => {
        mockPro = { locked: true, pending: false };
        mockRegion = "DE";
        const { getByText, rerender } = await render(adoption());
        await act(async () => undefined);

        expect(mockReconcile).not.toHaveBeenCalled();
        expect(getByText("settled")).toBeTruthy();

        mockMeta = { freeSyncOptIn: "acct-before" };
        await rerender(adoption());
        await act(async () => undefined);
        expect(mockReconcile).not.toHaveBeenCalled();

        mockMeta = { freeSyncOptIn: "acct-1" };
        await rerender(adoption());
        await act(async () => undefined);

        expect(mockReconcile).toHaveBeenCalledOnce();
        expect(getByText("resolving")).toBeTruthy();

        await act(async () => {
            mockRelease();
        });
        expect(getByText("settled")).toBeTruthy();
    });

    it("reconciles an open joined profile without waiting for the opt-in", async () => {
        mockPro = { locked: true, pending: false };
        mockRegion = "DE";
        mockJoined = true;
        await render(adoption());
        await act(async () => undefined);

        expect(mockReconcile).toHaveBeenCalledOnce();
    });

    it("reconciles a free account outside the opt-in regions without asking", async () => {
        mockPro = { locked: true, pending: false };
        mockRegion = "US";
        await render(adoption());
        await act(async () => undefined);

        expect(mockReconcile).toHaveBeenCalledOnce();
    });

    it("holds while the entitlement is still resolving on an opt-in device", async () => {
        mockPro = { locked: false, pending: true };
        mockRegion = "GB";
        const { getByText } = await render(adoption());
        await act(async () => undefined);

        expect(mockReconcile).not.toHaveBeenCalled();
        expect(getByText("resolving")).toBeTruthy();
    });
});
