import * as Effect from "effect/Effect";
import { posthog } from "posthog-js";
import { afterEach, expect, test, vi } from "vite-plus/test";

import { chooseConsent, startAnalytics } from "./analytics";

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

test("never starts replay from the automatic cookie grant and stops it on withdrawal", async () => {
    const storage = new Map<string, string>();
    vi.stubGlobal("localStorage", {
        getItem: (key: string) => storage.get(key) ?? null,
        removeItem: (key: string) => storage.delete(key),
        setItem: (key: string, value: string) => storage.set(key, value),
    });
    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal("location", new URL("https://tryoutlayr.com/pricing"));
    vi.stubGlobal("navigator", {});
    let optedIn = false;
    let recording = false;
    vi.spyOn(posthog, "set_config").mockImplementation(() => {});
    vi.spyOn(posthog, "init").mockReturnValue(posthog);
    vi.spyOn(posthog, "get_explicit_consent_status").mockReturnValue("pending");
    vi.spyOn(posthog, "has_opted_in_capturing").mockImplementation(() => optedIn);
    vi.spyOn(posthog, "opt_in_capturing").mockImplementation(() => {
        optedIn = true;
    });
    vi.spyOn(posthog, "opt_out_capturing").mockImplementation(() => {
        optedIn = false;
    });
    vi.spyOn(posthog, "startSessionRecording").mockImplementation(() => {
        recording = true;
    });
    vi.spyOn(posthog, "stopSessionRecording").mockImplementation(() => {
        recording = false;
    });

    await Effect.runPromise(startAnalytics("test", "US", "site"));
    window.dispatchEvent(new Event("scroll"));
    expect(optedIn).toBeTruthy();
    expect(recording).toBeFalsy();
    chooseConsent(true);
    window.dispatchEvent(new Event("scroll"));
    expect(recording).toBeTruthy();
    const withdrawal = Object.assign(new Event("storage"), { key: "__ph_opt_in_out_older", newValue: "0" });
    window.dispatchEvent(withdrawal);
    expect(optedIn).toBeFalsy();
    expect(recording).toBeFalsy();
    chooseConsent(true);
    window.dispatchEvent(new Event("scroll"));
    expect(recording).toBeTruthy();
    chooseConsent(false);
    expect(recording).toBeFalsy();
});
