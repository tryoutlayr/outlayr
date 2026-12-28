/// <reference types="vite/client" />

import { EventType, toServerSentEventsResponse } from "@tanstack/ai";
import type { StreamChunk } from "@tanstack/ai";
import { convexTest } from "convex-test";
import * as Effect from "effect/Effect";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";

import { internal } from "../convex/_generated/api";
import type { ActionCtx } from "../convex/_generated/server";
import schema from "../convex/schema";
import { eraseOriStreams, eraseOriThreadStreams } from "./oriStreamLog";
import { cancelOriStream, oriStreamLog } from "./oriStreamLog.adapter";
import { READ_BATCH } from "./oriStreamLog.spec";
import { accountDeletionJob, modules } from "./test.helpers";

const MINUTE = 60_000;
const DANIEL = "daniel";
const STRANGER = "stranger";

beforeEach(() => {
    vi.useFakeTimers();
});
afterEach(() => {
    vi.useRealTimers();
});

const text = (delta: string): StreamChunk => ({ delta, messageId: "m", type: EventType.TEXT_MESSAGE_CONTENT });
const finished = (finishReason: "stop" | "tool_calls"): StreamChunk => ({
    finishReason,
    runId: "r",
    threadId: "chat",
    type: EventType.RUN_FINISHED,
});

function setup() {
    const t = convexTest(schema, modules);
    // SAFETY: outside a function `t` runs these exactly as an action's ctx does; only their generics differ.
    const ctx = { runMutation: t.mutation, runQuery: t.query } as Pick<ActionCtx, "runMutation" | "runQuery">;
    const attach = (userId: string, offset: string | null = "-1", runId = "r") =>
        oriStreamLog(ctx, {
            request: new Request(
                `https://x.test/ori?runId=${runId}`,
                offset === null ? {} : { headers: { "Last-Event-ID": offset } }
            ),
            userId,
        });
    const produce = (userId = DANIEL, { runId = "r", threadId = "chat" } = {}) => {
        const abortController = new AbortController();
        const log = oriStreamLog(ctx, {
            request: new Request("https://x.test/ori", { headers: { "X-Run-Id": runId }, method: "POST" }),
            userId,
            writer: { abortController, threadId },
        });
        return { abortController, log };
    };
    /** Reads to the end like a phone would; a reader that never ends fails the test by timing out. */
    const readAll = async (userId: string, offset = "-1") => {
        const seen: { chunk: StreamChunk; offset: string }[] = [];
        for await (const entry of attach(userId, offset).read(offset)) {
            seen.push(entry);
        }
        return seen;
    };
    const rows = () =>
        t.run(async (db) => ({
            chunks: (await db.db.query("oriStreamChunks").collect()).length,
            runs: (await db.db.query("oriStreamRuns").collect()).length,
        }));
    return { attach, ctx, produce, readAll, rows, t };
}

const chunksOf = (entries: { chunk: StreamChunk }[]) => entries.map(({ chunk }) => chunk);

test("a phone that comes back at any point gets every chunk it missed, once and in order", async () => {
    const { produce, readAll } = setup();
    const { log } = produce();
    const sent = Array.from({ length: READ_BATCH + 5 }, (_, index) => text(`${index} `));
    const offsets = [...(await log.append(sent.slice(0, 3))), ...(await log.append(sent.slice(3)))];
    await log.close();

    expect(new Set(offsets).size).toBe(sent.length);
    expect(chunksOf(await readAll(DANIEL))).toStrictEqual(sent);
    for (const at of [0, 2, 3, READ_BATCH - 1, sent.length - 1]) {
        const rest = await readAll(DANIEL, offsets[at]);
        expect(chunksOf(rest)).toStrictEqual(sent.slice(at + 1));
        expect(rest.map(({ offset }) => offset)).toStrictEqual(offsets.slice(at + 1));
    }
});

test("two readers follow a live reply past its tool call to the real end", async () => {
    const { produce, readAll } = setup();
    const { log } = produce();
    const sent = [text("a"), finished("tool_calls"), text("b"), finished("stop")];
    await log.append(sent.slice(0, 2));
    const readers = Promise.all([readAll(DANIEL), readAll(DANIEL)]);

    // Longer than the lease: the model is silent, and only the heartbeat says the writer is alive.
    await vi.advanceTimersByTimeAsync(MINUTE);
    await log.append(sent.slice(2));
    await log.close();
    await vi.advanceTimersByTimeAsync(1000);

    expect((await readers).map(chunksOf)).toStrictEqual([sent, sent]);
});

test("another person can neither read nor stop a reply, even knowing its id", async () => {
    const { attach, ctx, produce, readAll } = setup();
    const { abortController, log } = produce();
    const [offset = ""] = await log.append([text("rent is 900")]);

    await expect(attach(STRANGER).snapshot()).resolves.toStrictEqual([]);
    await expect(readAll(STRANGER, offset)).rejects.toThrow("no longer available");
    await cancelOriStream(ctx, { runId: "r", userId: STRANGER });
    await log.append([text("more")]);
    expect(abortController.signal.aborted).toBeFalsy();

    // The same id on the stranger's phone is a different reply.
    const theirs = produce(STRANGER);
    await theirs.log.append([text("theirs")]);
    expect(chunksOf(await attach(STRANGER).snapshot())).toStrictEqual([text("theirs")]);
    expect(chunksOf(await attach(DANIEL).snapshot())).toStrictEqual([text("rent is 900"), text("more")]);
});

test("readers of a reply whose process died all get one error and an end", async () => {
    const { ctx, readAll } = setup();
    // A writer that stops without `close` or a heartbeat, as a killed process does.
    await ctx.runMutation(internal.oriStreamLog.open, {
        chunks: [JSON.stringify(text("a"))],
        runId: "r",
        threadId: "chat",
        userId: DANIEL,
    });
    const readers = Promise.all([readAll(DANIEL), readAll(DANIEL)]);
    await vi.advanceTimersByTimeAsync(MINUTE);

    for (const seen of await readers) {
        expect(chunksOf(seen)).toMatchObject([text("a"), { code: "interrupted", type: "RUN_ERROR" }]);
    }
});

test("a reply that finished but was never closed ends without an error after its end", async () => {
    const { ctx, readAll } = setup();
    await ctx.runMutation(internal.oriStreamLog.open, {
        chunks: [text("a"), finished("stop")].map((chunk) => JSON.stringify(chunk)),
        runId: "r",
        threadId: "chat",
        userId: DANIEL,
    });
    const reader = readAll(DANIEL);
    await vi.advanceTimersByTimeAsync(MINUTE);

    expect(chunksOf(await reader)).toStrictEqual([text("a"), finished("stop")]);
});

test("a reader of a reply that never started gets an end", async () => {
    const { readAll } = setup();
    const [reader] = await Promise.all([Promise.allSettled([readAll(DANIEL)]), vi.advanceTimersByTimeAsync(MINUTE)]);
    expect(reader[0]).toMatchObject({ reason: { reason: "expired" }, status: "rejected" });
});

test("a stop reaches a silent model within the heartbeat, and the log still ends", async () => {
    const { ctx, produce, readAll } = setup();
    const { abortController, log } = produce();
    async function* thinking(): AsyncGenerator<StreamChunk> {
        yield text("let me see");
        await new Promise<void>((resolve) => {
            abortController.signal.addEventListener("abort", () => resolve());
        });
    }
    toServerSentEventsResponse(thinking(), { abortController, durability: { adapter: log } });
    await vi.advanceTimersByTimeAsync(5000);
    expect(abortController.signal.aborted).toBeFalsy();

    await cancelOriStream(ctx, { runId: "r", userId: DANIEL });
    await cancelOriStream(ctx, { runId: "r", userId: DANIEL });
    await vi.advanceTimersByTimeAsync(2100);
    expect(abortController.signal.aborted).toBeTruthy();

    const reader = readAll(DANIEL);
    await vi.advanceTimersByTimeAsync(1000);
    const stopped = chunksOf(await reader);
    expect(stopped.at(-1)).toMatchObject({ code: "aborted", type: "RUN_ERROR" });

    await cancelOriStream(ctx, { runId: "r", userId: DANIEL });
    expect(chunksOf(await readAll(DANIEL))).toStrictEqual(stopped);
});

test("a stop that arrives before its reply stops it at the first write", async () => {
    const { ctx, produce } = setup();
    await cancelOriStream(ctx, { runId: "r", userId: DANIEL });
    const { abortController, log } = produce();
    await log.append([text("a")]);
    expect(abortController.signal.aborted).toBeTruthy();
    await log.append([text("b")]);
    await log.close();
    expect(chunksOf(await log.snapshot())).toStrictEqual([text("a"), text("b")]);
});

test("a repeated POST cannot write into a reply that already exists", async () => {
    const { produce } = setup();
    const first = produce();
    await first.log.append([text("a")]);
    const second = produce();
    await expect(second.log.append([text("again")])).rejects.toThrow("cannot be stored");
    expect(second.abortController.signal.aborted).toBeTruthy();
    expect(chunksOf(await first.log.snapshot())).toStrictEqual([text("a")]);
});

test("a log is erased five minutes after its reply ends, however long the reply took", async () => {
    const { produce, rows, t } = setup();
    const { log } = produce();
    await log.append(Array.from({ length: 600 }, () => text("a")));
    await vi.advanceTimersByTimeAsync(7 * MINUTE);
    await log.close();
    await vi.advanceTimersByTimeAsync(4 * MINUTE);
    await t.finishInProgressScheduledFunctions();
    await expect(rows()).resolves.toStrictEqual({ chunks: 600, runs: 1 });
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    await t.finishInProgressScheduledFunctions();
    await expect(rows()).resolves.toStrictEqual({ chunks: 0, runs: 0 });
});

test("erasing a chat takes only that chat's logs and stops the reply still writing one", async () => {
    const { attach, produce, t } = setup();
    const live = produce(DANIEL, { runId: "live", threadId: "gone" });
    const other = produce(DANIEL, { runId: "other", threadId: "kept" });
    const theirs = produce(STRANGER, { runId: "theirs", threadId: "gone" });
    await Promise.all([live, other, theirs].map(({ log }) => log.append([text("a")])));

    await t.run((ctx) => Effect.runPromise(eraseOriThreadStreams(ctx, { threadId: "gone", userId: DANIEL })));

    await expect(live.log.append([text("b")])).rejects.toThrow("already ended");
    expect(live.abortController.signal.aborted).toBeTruthy();
    await expect(attach(DANIEL, "-1", "live").snapshot()).resolves.toStrictEqual([]);
    await expect(attach(DANIEL, "-1", "other").snapshot()).resolves.toHaveLength(1);
    await expect(attach(STRANGER, "-1", "theirs").snapshot()).resolves.toHaveLength(1);
});

test("deleting a person erases every log of theirs, and nothing writes one back", async () => {
    const { produce, rows, t } = setup();
    const live = produce(DANIEL, { runId: "long" });
    await live.log.append(Array.from({ length: 600 }, () => text("a")));
    await produce(DANIEL, { runId: "short" }).log.append([text("a")]);
    await produce(STRANGER).log.append([text("a")]);

    await t.run((ctx) => ctx.db.insert("accountDeletionJobs", accountDeletionJob(DANIEL)));
    let done = false;
    while (!done) {
        ({ done } = await t.run((ctx) => Effect.runPromise(eraseOriStreams(ctx, DANIEL))));
    }

    await expect(live.log.append([text("b")])).rejects.toThrow("already ended");
    await expect(produce(DANIEL, { runId: "new" }).log.append([text("c")])).rejects.toThrow("cannot be stored");
    await expect(rows()).resolves.toStrictEqual({ chunks: 1, runs: 1 });
});
