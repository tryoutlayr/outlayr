import { BaseConvexClient } from "convex/browser";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";

const ZERO_TS = "AAAAAAAAAAA=";
const STALE_TS = "BQAAAAAAAAA=";
const FIRST_TS = "AQAAAAAAAAA=";

class FakeSocket extends EventTarget implements WebSocket {
    static instances: FakeSocket[] = [];
    static readonly CONNECTING = 0 as const;
    static readonly OPEN = 1 as const;
    static readonly CLOSING = 2 as const;
    static readonly CLOSED = 3 as const;

    readonly CONNECTING = 0 as const;
    readonly OPEN = 1 as const;
    readonly CLOSING = 2 as const;
    readonly CLOSED = 3 as const;
    readonly bufferedAmount = 0;
    readonly extensions = "";
    readonly protocol = "";
    readonly readyState: 0 | 1 | 2 | 3 = 1;
    readonly url = "";
    binaryType: BinaryType = "blob";

    readonly sent: { type: string }[] = [];
    closed = false;
    onopen: ((this: WebSocket, event?: Event) => unknown) | null = null;
    onclose: ((this: WebSocket, event?: { code: number; reason: string }) => unknown) | null = null;
    onerror: ((this: WebSocket, event?: Event) => unknown) | null = null;
    onmessage: ((this: WebSocket, message?: { data: string }) => unknown) | null = null;

    constructor() {
        super();
        FakeSocket.instances.push(this);
    }

    send(data: string) {
        this.sent.push(JSON.parse(data));
    }

    close() {
        this.closed = true;
        this.onclose?.({ code: 1000, reason: "" });
    }

    ping() {
        return undefined;
    }

    receive(message: ServerFrame) {
        this.onmessage?.({ data: JSON.stringify(message) });
    }
}

const transition = (startTs: string) => ({
    type: "Transition",
    startVersion: { querySet: 0, ts: startTs, identity: 0 },
    endVersion: { querySet: 1, ts: FIRST_TS, identity: 0 },
    modifications: [{ type: "QueryUpdated", queryId: 0, value: 42, logLines: [] }],
});

type ServerFrame = ReturnType<typeof transition>;

beforeEach(() => {
    vi.useFakeTimers();
    FakeSocket.instances = [];
});

afterEach(() => {
    vi.useRealTimers();
});

test("reconnects and resyncs when a transition starts from a version the client no longer has", async () => {
    const client = new BaseConvexClient("https://example.convex.cloud", () => undefined, {
        webSocketConstructor: FakeSocket,
        unsavedChangesWarning: false,
        logger: false,
    });
    client.subscribe("ledger:list", {});

    const [first] = FakeSocket.instances;
    first?.onopen?.();
    expect(() => first?.receive(transition(STALE_TS))).not.toThrow();
    expect(first?.closed).toBe(true);
    expect(client.localQueryResult("ledger:list", {})).toBeUndefined();

    await vi.runOnlyPendingTimersAsync();
    const [, second] = FakeSocket.instances;
    second?.onopen?.();
    expect(second?.sent.map(({ type }) => type)).toContain("ModifyQuerySet");
    second?.receive(transition(ZERO_TS));

    expect(client.localQueryResult("ledger:list", {})).toBe(42);
    await client.close();
});

const connect = () =>
    new BaseConvexClient("https://example.convex.cloud", () => undefined, {
        webSocketConstructor: FakeSocket,
        unsavedChangesWarning: false,
        logger: false,
    });

test("closes a socket that opens after it already closed, then reconnects", async () => {
    const client = connect();
    const [first] = FakeSocket.instances;
    first?.onclose?.({ code: 1006, reason: "" });

    expect(() => first?.onopen?.()).not.toThrow();
    expect(first?.closed).toBe(true);
    expect(client.connectionState().isWebSocketConnected).toBe(false);

    await vi.runOnlyPendingTimersAsync();
    const [, second] = FakeSocket.instances;
    second?.onopen?.();
    expect(client.connectionState().isWebSocketConnected).toBe(true);
    await client.close();
});

test("keeps the reconnecting socket when the old one opens late", async () => {
    const client = connect();
    const [first] = FakeSocket.instances;
    first?.onclose?.({ code: 1006, reason: "" });
    await vi.runOnlyPendingTimersAsync();
    const [, second] = FakeSocket.instances;

    first?.onopen?.();
    expect(first?.closed).toBe(true);
    expect(client.connectionState().isWebSocketConnected).toBe(false);

    second?.onopen?.();
    expect(second?.closed).toBe(false);
    expect(client.connectionState().isWebSocketConnected).toBe(true);
    await client.close();
});
