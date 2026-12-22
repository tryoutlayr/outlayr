import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";

const consent = vi.hoisted(() => {
    const listeners = new Set<() => void>();
    const state: { value: "denied" | "granted" | "pending" | null } = { value: "granted" };
    return {
        listeners,
        notify: () => {
            for (const listener of listeners) {
                listener();
            }
        },
        readConsent: () => state.value,
        state,
        subscribeConsent: (listener: () => void) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
    };
});

vi.mock("@outlayr/shared/analytics", () => ({
    readConsent: consent.readConsent,
    subscribeConsent: consent.subscribeConsent,
}));

interface StubOptions {
    entries?: readonly (readonly [string, string])[];
    gpc?: boolean;
    referrer?: string;
    url: string;
}

interface FbqStub {
    callMethod?: (...args: unknown[]) => void;
    queue: unknown[][];
}

function stubEnvironment({ entries = [], gpc = false, referrer = "", url }: StubOptions) {
    const appended: { async?: boolean; src?: string }[] = [];
    const onLoad: (() => void)[] = [];
    const cookieWrites: string[] = [];
    const storage = new Map<string, string>(entries);
    const documentStub = {
        addEventListener: vi.fn(),
        cookie: "",
        createElement: () => ({
            addEventListener: (_type: "load", listener: () => void) => {
                onLoad.push(listener);
            },
        }),
        head: {
            append: (element: { async?: boolean; src?: string }) => {
                appended.push(element);
            },
        },
        referrer,
    };
    Object.defineProperty(documentStub, "cookie", {
        configurable: true,
        get: () => "",
        set: (value: string) => {
            cookieWrites.push(value);
        },
    });
    const windowStub: { _fbq?: FbqStub; fbq?: FbqStub } = {};
    vi.stubGlobal("window", windowStub);
    vi.stubGlobal("document", documentStub);
    vi.stubGlobal("location", new URL(url));
    vi.stubGlobal("navigator", { globalPrivacyControl: gpc, userAgent: "Mozilla/5.0" });
    vi.stubGlobal("localStorage", {
        getItem: (key: string) => storage.get(key) ?? null,
        removeItem: (key: string) => {
            storage.delete(key);
        },
        setItem: (key: string, value: string) => {
            storage.set(key, value);
        },
    });
    const scriptLoads = () => {
        for (const listener of onLoad) {
            listener();
        }
    };
    return { appended, cookieWrites, scriptLoads, storage, windowStub };
}

async function start(options: StubOptions) {
    const env = stubEnvironment(options);
    consent.state.value = "granted";
    vi.resetModules();
    const pixel = await import("./meta-pixel");
    pixel.startMetaPixel();
    return { ...env, pixel };
}

beforeEach(() => {
    vi.stubEnv("PROD", true);
});

afterEach(() => {
    consent.listeners.clear();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.resetModules();
});

test("does not load the pixel without this banner's Allow, even when the old affiliate key is stored", async () => {
    for (const entries of [[], [["outlayr.affiliateAllowed", "true"] as const]] as const) {
        const { appended, windowStub } = await start({
            entries,
            url: "https://tryoutlayr.com/get?utm_source=meta&fbclid=abc",
        });
        expect(appended).toHaveLength(0);
        expect(windowStub.fbq).toBeUndefined();
        consent.listeners.clear();
    }
});

test("does not load the pixel for an organic Facebook link", async () => {
    const { appended } = await start({
        entries: [["outlayr.adsAllowed", "true"]],
        url: "https://tryoutlayr.com/get?fbclid=abc",
    });
    expect(appended).toHaveLength(0);
});

test("does not load the pixel on a shared report even when ads are allowed", async () => {
    const { appended, windowStub } = await start({
        entries: [["outlayr.adsAllowed", "true"]],
        url: "https://tryoutlayr.com/r/abc?utm_source=meta",
    });
    expect(appended).toHaveLength(0);
    expect(windowStub.fbq).toBeUndefined();
});

test("does not load the pixel after a private page, whose address would reach Meta as the referrer", async () => {
    const entries = [["outlayr.adsAllowed", "true"]] as const;
    const url = "https://tryoutlayr.com/?utm_source=meta";
    const fromReport = await start({ entries, referrer: "https://tryoutlayr.com/r/abc", url });
    expect(fromReport.appended).toHaveLength(0);
    consent.listeners.clear();
    const fromPricing = await start({ entries, referrer: "https://tryoutlayr.com/pricing", url });
    expect(fromPricing.appended).toHaveLength(1);
});

test("does not load the pixel when Global Privacy Control is on", async () => {
    const { appended, windowStub } = await start({
        entries: [["outlayr.adsAllowed", "true"]],
        gpc: true,
        url: "https://tryoutlayr.com/get?utm_source=meta",
    });
    expect(appended).toHaveLength(0);
    expect(windowStub.fbq).toBeUndefined();
});

test("declining clears the choice and both cookies, and allowing again resumes the pixel", async () => {
    const { cookieWrites, pixel, scriptLoads, storage, windowStub } = await start({
        entries: [["outlayr.adsAllowed", "true"]],
        url: "https://tryoutlayr.com/get?utm_source=meta",
    });
    scriptLoads();
    expect(windowStub.fbq?.queue).toContainEqual(["track", "PageView"]);

    consent.state.value = "denied";
    consent.notify();
    expect(storage.has("outlayr.adsAllowed")).toBe(false);
    for (const name of ["_fbp", "_fbc"]) {
        for (const domain of [".tryoutlayr.com", "tryoutlayr.com"]) {
            expect(cookieWrites).toContain(`${name}=; max-age=0; path=/; domain=${domain}`);
        }
    }
    expect(windowStub.fbq?.queue.at(-1)).toEqual(["consent", "revoke"]);

    consent.state.value = "granted";
    pixel.chooseAds(true);
    consent.notify();
    expect(windowStub.fbq?.queue.at(-1)).toEqual(["consent", "grant"]);
});

test("sends nothing when another tab withdraws while the script downloads", async () => {
    const { scriptLoads, storage, windowStub } = await start({
        entries: [["outlayr.adsAllowed", "true"]],
        url: "https://tryoutlayr.com/get?utm_source=meta",
    });
    storage.delete("outlayr.adsAllowed");
    scriptLoads();
    expect(windowStub.fbq?.queue).toEqual([]);
});
