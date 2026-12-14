// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { AuthGate } from "@/domain/auth-gate";

import { startPostHog } from "./posthog";
import { usePostHogIdentity } from "./posthog-identity";

const session: { accountId: string | null; gate: AuthGate } = { accountId: null, gate: "restoring" };
const sdk = vi.hoisted(() => {
    vi.stubGlobal("__DEV__", false);
    return { anonymous: "anon-1", distinct: "anon-1", optedOut: true, ready: Promise.resolve() };
});

vi.mock("@/lib/auth-session", () => ({ useAuthSession: () => session }));
vi.mock("@/env", () => ({ ENV: { EXPO_PUBLIC_POSTHOG_PROJECT_TOKEN: "test" } }));
vi.mock("@/lib/purchase-listener", () => ({ purchaseListener: null }));
vi.unmock("@/lib/posthog");
vi.mock("posthog-react-native", () => ({
    PostHogPersistedProperty: { OptedOut: "opted_out" },
    default: class MockPostHog {
        constructor(_token: string, options: { captureAppLifecycleEvents?: boolean }) {
            if (options.captureAppLifecycleEvents === false) {
                this.reset = () => {};
            }
        }
        getAnonymousId = () => sdk.anonymous;
        getDistinctId = () => sdk.distinct;
        ready = () => sdk.ready;
        identify(id: string) {
            if (id !== sdk.distinct) {
                sdk.anonymous = sdk.distinct;
                sdk.distinct = id;
            }
        }
        reset(keep: string[] = []) {
            sdk.anonymous = "anon-2";
            sdk.distinct = sdk.anonymous;
            if (!keep.includes("opted_out")) {
                sdk.optedOut = false;
            }
        }
    },
}));

function setSession(accountId: string | null, gate: AuthGate) {
    session.accountId = accountId;
    session.gate = gate;
}

beforeEach(() => {
    startPostHog(false, false);
    sdk.anonymous = "anon-1";
    sdk.distinct = "anon-1";
    sdk.optedOut = true;
    sdk.ready = Promise.resolve();
    setSession(null, "restoring");
});

describe("usePostHogIdentity", () => {
    it("links a first sign-in to the existing anonymous session", async () => {
        const { rerender } = await renderHook(() => usePostHogIdentity(true));
        setSession("acct-1", "signed-in");
        await rerender(undefined);
        await waitFor(() => expect(sdk.distinct).toBe("acct-1"));
        expect(sdk.anonymous).toBe("anon-1");
    });

    it("keeps the device opt-out when an identified session signs out", async () => {
        setSession("acct-1", "signed-in");
        const { rerender } = await renderHook(() => usePostHogIdentity(true));
        await waitFor(() => expect(sdk.distinct).toBe("acct-1"));
        setSession(null, "signed-out");
        await rerender(undefined);
        await waitFor(() => expect(sdk.distinct).toBe("anon-2"));
        expect(sdk.optedOut).toBe(true);
    });

    it("clears stale sign-in data on a signed-out launch without re-enabling capture", async () => {
        sdk.distinct = "acct-1";
        setSession(null, "signed-out");
        await renderHook(() => usePostHogIdentity(true));
        await waitFor(() => expect(sdk.distinct).toBe("anon-2"));
        expect(sdk.optedOut).toBe(true);
    });

    it("does not link one account to another or change consent on a direct switch", async () => {
        sdk.distinct = "acct-1";
        setSession("acct-2", "signed-in");
        await renderHook(() => usePostHogIdentity(true));
        await waitFor(() => expect(sdk.distinct).toBe("acct-2"));
        expect(sdk.anonymous).toBe("anon-2");
        expect(sdk.optedOut).toBe(true);
    });

    it("ignores a stale sign-out when the session signs back in before storage is ready", async () => {
        let release = () => {};
        sdk.ready = new Promise<void>((resolve) => {
            release = resolve;
        });
        sdk.distinct = "acct-1";
        setSession(null, "signed-out");
        const { rerender } = await renderHook(() => usePostHogIdentity(true));
        setSession("acct-1", "signed-in");
        await rerender(undefined);
        await act(async () => {
            release();
            await sdk.ready;
        });
        expect(sdk.distinct).toBe("acct-1");
        expect(sdk.anonymous).toBe("anon-1");
    });

    it("ignores the provisional null while a signed-in user re-authenticates", async () => {
        setSession("acct-1", "signed-in");
        const { rerender } = await renderHook(() => usePostHogIdentity(true));
        await waitFor(() => expect(sdk.distinct).toBe("acct-1"));
        setSession(null, "restoring");
        await rerender(undefined);
        setSession("acct-1", "signed-in");
        await rerender(undefined);
        expect(sdk.anonymous).toBe("anon-1");
    });
});
