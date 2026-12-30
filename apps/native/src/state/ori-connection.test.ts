import { StreamHttpError } from "@tanstack/ai-react";
import type { UIMessage, xhrServerSentEvents } from "@tanstack/ai-react";
import { afterEach, beforeEach, describe, expect, it, test, vi } from "vite-plus/test";

import { createOriLine, saidAgain } from "./ori-line";
import type { OriLine } from "./ori-line";
import type { OriSaid } from "./ori-unsent";

type Sse = ReturnType<typeof xhrServerSentEvents>;
type Chunk = Sse["connect"] extends (...args: never[]) => AsyncIterable<infer Item> ? Item : never;

/** The server, and what happens to a request on its way there or back. */
const mockServer = {
    active: null as string | null,
    joined: [] as string[],
    messages: [] as UIMessage[],
    online: true,
    post: (() => undefined) as (id: string, runId: string, signal: AbortSignal) => Promise<void> | void,
    posts: [] as string[],
};

vi.mock("@tanstack/ai-react", async (importOriginal) => {
    // As Expo's fetch reports it: a plain error, unlike the browser's TypeError.
    const lost = () => new Error("fetch failed: Failed to connect to /127.0.0.1:3231");
    return {
        ...(await importOriginal<typeof import("@tanstack/ai-react")>()),
        xhrServerSentEvents: () => ({
            async *connect([message]: UIMessage[], _: unknown, signal: AbortSignal, run: { runId: string }) {
                if (!mockServer.online) {
                    throw Object.assign(new Error("XHR request failed"), { name: "StreamReadError" });
                }
                mockServer.posts.push(message?.id ?? "");
                await mockServer.post(message?.id ?? "", run.runId, signal);
                yield { runId: run.runId, type: "RUN_STARTED" };
            },
            hydrate: () => {
                const { active, messages, online } = mockServer;
                return online
                    ? Promise.resolve({
                          activeRun: active === null ? null : { runId: active },
                          interrupts: null,
                          messages,
                      })
                    : Promise.reject(lost());
            },
            async *joinRun(runId: string) {
                mockServer.joined.push(runId);
                yield { runId, type: "RUN_STARTED" };
            },
        }),
    };
});

const lineOf = () =>
    createOriLine("thread", {
        isNew: () => false,
        recorded: () => undefined,
        report: () => ({ outcomes: [], today: "2026-12-28" }),
        token: () => Promise.resolve(null),
        url: "http://localhost/ori/chat",
    });

const words = (id: string): OriSaid => ({ id, photo: null, take: null, text: id });
const asked = (id: string, noted?: { answering?: string; stopped?: true }): UIMessage => ({
    id,
    parts: [{ content: id, type: "text" }],
    role: "user",
    ...(noted && { metadata: { ori: noted } }),
});
// SAFETY: only the fields that tell an answer is whole are read here.
const answer = (id: string) =>
    ({ id, parts: [{ data: {}, status: "complete", type: "structured-output" }], role: "assistant" }) as UIMessage;

/** Sends as the library does, and tells the line when that fails. */
async function send(line: OriLine, id: string, runId: string) {
    const heard: Chunk[] = [];
    const messages = [asked(id)];
    const reply = (async () => {
        try {
            for await (const chunk of line.connection.connect(messages, {}, new AbortController().signal, {
                runId,
                threadId: "thread",
            })) {
                heard.push(chunk);
            }
        } catch (error) {
            line.fail(error instanceof Error ? error : new Error("unknown"), id);
        }
    })();
    await vi.advanceTimersByTimeAsync(2000);
    await reply;
    return heard;
}

function say(line: OriLine, id: string) {
    line.say(words(id), true);
    line.letGo(true);
}

beforeEach(() => {
    vi.useFakeTimers();
    Object.assign(mockServer, {
        active: null,
        joined: [],
        messages: [],
        online: true,
        post: () => undefined,
        posts: [],
    });
});
afterEach(() => {
    vi.useRealTimers();
});

describe("a connection lost before the first word of a reply", () => {
    it("picks up the reply the server had already begun, and never sends the message twice", async () => {
        const line = lineOf();
        say(line, "coffee");
        mockServer.post = (id, runId) => {
            Object.assign(mockServer, { active: runId, messages: [asked(id)] });
            throw new TypeError("Network request failed");
        };
        await expect(send(line, "coffee", "run-1")).resolves.toMatchObject([{ runId: "run-1" }]);
        expect(mockServer.posts).toStrictEqual(["coffee"]);
        expect(line.get().taken.has("coffee")).toBe(true);
    });

    it("never takes another phone's reply for its own, and says its own failed", async () => {
        const line = lineOf();
        say(line, "coffee");
        mockServer.post = (id) => {
            mockServer.post = () => undefined;
            // Its run died, and another phone began the next one in the same chat.
            Object.assign(mockServer, { active: "run-b", messages: [asked(id)] });
            setTimeout(() => {
                Object.assign(mockServer, { active: null, messages: [asked(id), asked("taxi"), answer("b")] });
            }, 1000);
            throw new TypeError("Network request failed");
        };
        await send(line, "coffee", "run-a");
        expect(mockServer.joined).toStrictEqual([]);
        expect(line.get().failures.get("coffee")).toBe("provider");
    });

    it("follows the run of its message when another phone sent it again", async () => {
        const line = lineOf();
        say(line, "coffee");
        mockServer.post = (id) => {
            Object.assign(mockServer, { active: "run-b", messages: [asked(id, { answering: "run-b" })] });
            throw new TypeError("Network request failed");
        };
        await send(line, "coffee", "run-a");
        expect(mockServer.joined).toStrictEqual(["run-b"]);
    });

    it("sends again what the server never saw", async () => {
        const line = lineOf();
        say(line, "coffee");
        mockServer.post = () => {
            mockServer.post = () => undefined;
            throw new TypeError("Network request failed");
        };
        await expect(send(line, "coffee", "run-1")).resolves.toHaveLength(1);
        expect(mockServer.posts).toStrictEqual(["coffee", "coffee"]);
    });

    it("asks for a request that never ends once the network is back", async () => {
        const line = lineOf();
        say(line, "coffee");
        mockServer.post = (id, _, signal) => {
            mockServer.messages = [asked(id), answer("a")];
            setTimeout(() => line.reload(), 100);
            return new Promise((_resolve, reject) => {
                signal.addEventListener("abort", () => reject(new TypeError("Network request failed")));
            });
        };
        await expect(send(line, "coffee", "run-1")).resolves.toStrictEqual([]);
        expect(line.get()).toMatchObject({ saved: [{ id: "coffee" }, { id: "a" }] });
    });

    it("shows the answer written meanwhile once the network is back, and lets the queue go on", async () => {
        const line = lineOf();
        say(line, "coffee");
        line.say(words("taxi"), false);
        mockServer.post = (id) => {
            Object.assign(mockServer, { messages: [asked(id), answer("a")], online: false });
            throw new TypeError("Network request failed");
        };
        await send(line, "coffee", "run-1");
        expect(line.get().failures.get("coffee")).toBe("offline");
        expect(line.letGo(true)).toStrictEqual([]);

        mockServer.online = true;
        line.reload();
        await vi.advanceTimersByTimeAsync(10);
        expect(line.get().failures.size).toBe(0);
        expect(line.letGo(true).map(({ id }) => id)).toStrictEqual(["taxi"]);
    });

    it("sends by itself what never left, but only while the person still expects it", async () => {
        const wait = async (ms: number) => {
            const line = lineOf();
            say(line, "coffee");
            mockServer.online = false;
            await send(line, "coffee", "run-1");
            await vi.advanceTimersByTimeAsync(ms);
            mockServer.online = true;
            line.reload();
            await vi.advanceTimersByTimeAsync(10);
            return line.get().back;
        };
        await expect(wait(30_000)).resolves.toBe("coffee");
        await expect(wait(5 * 60_000)).resolves.toBeNull();
    });
});

test("sends a message the person stopped when they ask for it again", async () => {
    const line = lineOf();
    say(line, "coffee");
    await send(line, "coffee", "run-1");
    line.stop("coffee");
    mockServer.messages = [asked("coffee", { stopped: true })];
    line.tryAgain(words("coffee"));
    await send(line, "coffee", "run-2");
    expect(mockServer.posts).toStrictEqual(["coffee", "coffee"]);
});

test("reads the answer another phone already got for the same message", async () => {
    const line = lineOf();
    say(line, "coffee");
    mockServer.post = (id) => {
        mockServer.messages = [asked(id), answer("a")];
        throw new StreamHttpError("settled", 409, null);
    };
    await send(line, "coffee", "run-1");
    expect(line.get().failures.size).toBe(0);
    expect(line.get().saved).toHaveLength(2);
});

describe("a failed message of another phone, sent again from both", () => {
    /** Taps Try Again on the failure this phone still shows, and sends what comes out of it. */
    async function retry(line: OriLine) {
        line.loaded([asked("coffee")]);
        line.tryAgain(saidAgain(line.get(), { id: "coffee", text: "coffee" }, "coffee"));
        for (const { id } of line.letGo(true)) {
            await send(line, id, "run-a");
        }
    }

    it("shows the answer the other one got, and does not ask for it twice", async () => {
        const line = lineOf();
        mockServer.messages = [asked("coffee"), answer("b")];
        mockServer.post = (id) => {
            if (id === "coffee") {
                throw new StreamHttpError("settled", 409, null);
            }
        };
        await retry(line);
        expect(mockServer.posts).toStrictEqual(["coffee"]);
        expect(line.get().saved?.map(({ id }) => id)).toStrictEqual(["coffee", "b"]);
        expect(line.get().failures.size).toBe(0);
    });

    it("waits for the answer the other one is getting, and follows it", async () => {
        const line = lineOf();
        Object.assign(mockServer, { active: "run-b", messages: [asked("coffee", { answering: "run-b" })] });
        mockServer.post = () => {
            throw new StreamHttpError("busy", 423, null);
        };
        await retry(line);
        expect(mockServer.posts).toStrictEqual(["coffee"]);
        expect(mockServer.joined).toStrictEqual(["run-b"]);
        expect(line.get().failures.size).toBe(0);
    });
});
