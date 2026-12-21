import { beforeEach, expect, test, vi } from "vite-plus/test";

const sent: { event: string; properties: object }[] = [];

vi.mock("@/env", () => ({ ENV: { EXPO_PUBLIC_POSTHOG_PROJECT_TOKEN: "test" } }));
vi.mock("@/lib/purchase-listener", () => ({ purchaseListener: null }));
vi.unmock("@/lib/posthog");

type Message = (typeof sent)[number];
type Filter = (message: Message | null) => Message | null;

vi.mock("posthog-react-native", () => ({
    PostHogPersistedProperty: { OptedOut: "opted_out" },
    default: class GrantedClient {
        readonly filters: Filter[];
        constructor(_token: string, options: { before_send: Filter[]; captureAppLifecycleEvents?: boolean }) {
            this.filters = options.before_send;
            this.capture(options.captureAppLifecycleEvents === false ? "$exception" : "Application Updated");
        }
        capture(event: string, properties = {}) {
            const message = this.filters.reduce<Message | null>((current, filter) => filter(current), {
                event,
                properties,
            });
            if (message) {
                sent.push(message);
            }
        }
        ready = () => Promise.resolve();
        reset = () => {};
    },
}));

beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal("__DEV__", false);
    sent.length = 0;
});

test("drops startup events despite a stale SDK grant and never replays a refused link", async () => {
    const client = await import("./posthog");
    client.captureAppLink("backup_file", true);
    client.startPostHog(false, false);
    client.startPostHog(true, false);
    client.flushLaunchLink();
    expect(sent).toStrictEqual([]);
    client.captureAppLink("log", false);
    expect(sent).toStrictEqual([{ event: "app_link_opened", properties: { cold_start: false, target: "log" } }]);
});

test("keeps a cold link for a consenting device without turning on crash reports", async () => {
    const client = await import("./posthog");
    client.captureAppLink("backup_file", true);
    expect(sent).toStrictEqual([]);
    client.startPostHog(true, false);
    expect(sent).toStrictEqual([{ event: "Application Updated", properties: {} }]);
    client.flushLaunchLink();
    client.startPostHog(false, true);
    expect(client.researchClient()).toBeNull();
    client.posthog?.capture("Application Opened");
    expect(sent).toStrictEqual([
        { event: "Application Updated", properties: {} },
        { event: "app_link_opened", properties: { cold_start: true, target: "backup_file" } },
    ]);
});

test("starts neither client on a Test Lab device, whatever the robot consented to", async () => {
    vi.doMock("@/lib/test-lab", () => ({ isTestLab: true }));
    const client = await import("./posthog");
    client.startPostHog(true, true);
    expect(client.posthog).toBeNull();
    expect(client.crashReporter).toBeNull();
    expect(sent).toStrictEqual([]);
    vi.doUnmock("@/lib/test-lab");
});
