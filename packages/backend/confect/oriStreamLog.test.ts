/// <reference types="vite/client" />

import { EventType, toServerSentEventsResponse } from "@tanstack/ai";
import type { StreamChunk } from "@tanstack/ai";
import { convexTest } from "convex-test";
import { getFunctionName } from "convex/server";
import * as Effect from "effect/Effect";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";

import { internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import type { ActionCtx } from "../convex/_generated/server";
import schema from "../convex/schema";
import { eraseOriStreams, eraseOriThreadStreams } from "./oriStreamLog";
import { cancelOriStream, oriStreamLog } from "./oriStreamLog.adapter";
import { accountDeletionJob, modules, seedAuthUser } from "./test.helpers";

const MINUTE = 60_000;
/** More than one page of a read. */
const LONG = 205;

beforeEach(() => {
    vi.useFakeTimers();
});
afterEach(() => {
    vi.useRealTimers();
});

const text = (delta: string): StreamChunk => ({ delta, messageId: "m", type: EventType.TEXT_MESSAGE_CONTENT });
const finished = (
    finishReason: "stop" | "tool_calls",
    more: { metadata?: { tanstack: { loopStopped: true } }; outcome?: { interrupts: []; type: "interrupt" } } = {}
): StreamChunk => ({ finishReason, runId: "r", threadId: "chat", type: EventType.RUN_FINISHED, ...more });

type LogCtx = Pick<ActionCtx, "runMutation" | "runQuery">;
/** What happens to one call of a mutation: `run` makes it happen for real. */
type Fault = (name: string, run: () => Promise<unknown>) => Promise<unknown>;

async function setup() {
    const t = convexTest({ modules, schema, transactionLimits: true });
    const daniel = (await seedAuthUser(t)).userId;
    const stranger = (await seedAuthUser(t)).userId;
    // SAFETY: outside a function `t` runs these exactly as an action's ctx does; only their generics differ.
    const ctx = { runMutation: t.mutation, runQuery: t.query } as LogCtx;
    const faulty = (fault: Fault): LogCtx => {
        const runMutation = (...[ref, ...args]: Parameters<LogCtx["runMutation"]>) =>
            fault(getFunctionName(ref), () => ctx.runMutation(ref, ...args));
        // SAFETY: a fault only delays, drops or repeats the real answer.
        return { runMutation: runMutation as LogCtx["runMutation"], runQuery: ctx.runQuery };
    };
    const attach = (userId: string, offset = "-1", runId = "r") =>
        oriStreamLog(ctx, {
            request: new Request(`https://x.test/ori?runId=${runId}`, { headers: { "Last-Event-ID": offset } }),
            userId,
        });
    const chats = new Map<string, Id<"oriChats">>();
    for (const userId of [daniel, stranger]) {
        for (const threadId of ["another", "chat", "gone", "kept"]) {
            const empty = { length: 0, revision: 0 };
            const chat = { activity: empty, lastActiveAt: 1, message: empty, profileId: null, saved: 0, waiting: 0 };
            chats.set(
                `${userId} ${threadId}`,
                await t.run(({ db }) => db.insert("oriChats", { ...chat, threadId, userId }))
            );
        }
    }
    const chatOf = (userId: string, threadId: string) => {
        const chatId = chats.get(`${userId} ${threadId}`);
        if (chatId === undefined) {
            throw new Error(`No chat ${threadId}`);
        }
        return chatId;
    };
    const produce = (userId = daniel, { on = ctx, runId = "r", threadId = "chat" } = {}) => {
        const abortController = new AbortController();
        const log = oriStreamLog(on, {
            request: new Request("https://x.test/ori", { headers: { "X-Run-Id": runId }, method: "POST" }),
            userId,
            writer: { abortController, chatId: chatOf(daniel === userId ? daniel : stranger, threadId) },
        });
        return { abortController, log };
    };
    /** A writer whose process can be killed: from then on nothing it calls happens or answers. */
    const produceMortal = () => {
        let dead = false;
        const on = faulty((_, run) => (dead ? new Promise(() => {}) : run()));
        const kill = () => {
            dead = true;
        };
        return { ...produce(daniel, { on }), kill };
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
        t.run(async ({ db }) => ({
            chunks: (await db.query("oriStreamChunks").collect()).length,
            runs: (await db.query("oriStreamRuns").collect()).length,
        }));
    const eraseThread = (threadId: string) =>
        t.run(async (mutation) => {
            const chatId = chatOf(daniel, threadId);
            await Effect.runPromise(eraseOriThreadStreams(mutation, { chatId, threadId, userId: daniel }));
            await mutation.db.delete(chatId);
        });
    /** As when the server was down or the job failed. */
    const loseJobs = () =>
        t.run(async ({ db, scheduler }) => {
            const jobs = await db.system.query("_scheduled_functions").collect();
            await Promise.all(jobs.map(({ _id }) => scheduler.cancel(_id)));
        });
    return { attach, ctx, daniel, eraseThread, faulty, loseJobs, produce, produceMortal, readAll, rows, stranger, t };
}

const during = async <A>(ms: number, work: Promise<A>) => {
    const [result] = await Promise.all([work, vi.advanceTimersByTimeAsync(ms)]);
    return result;
};

const chunksOf = (entries: { chunk: StreamChunk }[]) => entries.map(({ chunk }) => chunk);

test("a phone that comes back at any point gets every chunk it missed, once and in order", async () => {
    const { daniel, produce, readAll } = await setup();
    const { log } = produce();
    const sent = Array.from({ length: LONG }, (_, index) => text(`${index} `));
    const offsets = [...(await log.append(sent.slice(0, 3))), ...(await log.append(sent.slice(3)))];
    await log.close();

    expect(new Set(offsets).size).toBe(sent.length);
    expect(chunksOf(await readAll(daniel))).toStrictEqual(sent);
    for (const at of [0, 2, 3, LONG - 6, sent.length - 1]) {
        const rest = await readAll(daniel, offsets[at]);
        expect(chunksOf(rest)).toStrictEqual(sent.slice(at + 1));
        expect(rest.map(({ offset }) => offset)).toStrictEqual(offsets.slice(at + 1));
    }
});

test("two readers follow a live reply past its tool call to the real end", async () => {
    const { daniel, produce, readAll } = await setup();
    const { log } = produce();
    const sent = [text("a"), finished("tool_calls"), text("b"), finished("stop")];
    await log.append(sent.slice(0, 2));
    const readers = Promise.all([readAll(daniel), readAll(daniel)]);

    // Longer than the lease: the model is silent, and only the heartbeat says the writer is alive.
    await vi.advanceTimersByTimeAsync(MINUTE);
    await log.append(sent.slice(2));
    await log.close();
    await vi.advanceTimersByTimeAsync(1000);

    expect((await readers).map(chunksOf)).toStrictEqual([sent, sent]);
});

test("another person can neither read nor stop a reply, even knowing its id", async () => {
    const { attach, ctx, daniel, produce, readAll, stranger } = await setup();
    const { abortController, log } = produce();
    const [offset = ""] = await log.append([text("rent is 900")]);

    await expect(attach(stranger).snapshot()).resolves.toStrictEqual([]);
    await expect(readAll(stranger, offset)).rejects.toThrow("no longer available");
    await cancelOriStream(ctx, { runId: "r", userId: stranger });
    await log.append([text("more")]);
    expect(abortController.signal.aborted).toBeFalsy();

    // The same id on the stranger's phone is a different reply.
    const theirs = produce(stranger);
    await theirs.log.append([text("theirs")]);
    expect(chunksOf(await attach(stranger).snapshot())).toStrictEqual([text("theirs")]);
    expect(chunksOf(await attach(daniel).snapshot())).toStrictEqual([text("rent is 900"), text("more")]);
});

test("readers of a reply whose process died all get one error and an end", async () => {
    const { daniel, produceMortal, readAll } = await setup();
    const { kill, log } = produceMortal();
    await log.append([text("a")]);
    kill();

    for (const seen of await during(MINUTE, Promise.all([readAll(daniel), readAll(daniel)]))) {
        expect(chunksOf(seen)).toMatchObject([text("a"), { code: "interrupted", type: "RUN_ERROR" }]);
    }
});

test.each([
    finished("stop"),
    finished("tool_calls", { metadata: { tanstack: { loopStopped: true } } }),
    finished("tool_calls", { outcome: { interrupts: [], type: "interrupt" } }),
])("a reply that finished but was never closed ends without an error after its end", async (last) => {
    const { daniel, produceMortal, readAll } = await setup();
    const { kill, log } = produceMortal();
    await log.append([text("a"), last]);
    kill();

    expect(chunksOf(await during(MINUTE, readAll(daniel)))).toStrictEqual([text("a"), last]);
});

test("a write that failed or lost its answer is sent again and stored once", async () => {
    const { attach, daniel, faulty, produce } = await setup();
    const calls = new Map<string, number>();
    // The first two tries of every write fail: one before it happened, one after.
    const on = faulty(async (name, run) => {
        const call = (calls.get(name) ?? 0) % 3;
        calls.set(name, call + 1);
        if (call > 0) {
            const answer = await run();
            if (call === 2) {
                return answer;
            }
        }
        throw new Error("connection lost");
    });
    const { log } = produce(daniel, { on });
    const sent = [text("a"), text("b"), text("c")];
    const offsets = [
        ...(await during(1000, log.append(sent.slice(0, 1)))),
        ...(await during(1000, log.append(sent.slice(1)))),
    ];
    await during(1000, log.close());

    const stored = await attach(daniel).snapshot();
    expect(chunksOf(stored)).toStrictEqual(sent);
    expect(stored.map(({ offset }) => offset)).toStrictEqual(offsets);
});

test("one write slower than the lease does not end a reply that is alive", async () => {
    const { daniel, faulty, produce, readAll } = await setup();
    let slow = false;
    const on = faulty(async (name, run) => {
        if (slow && name === "oriStreamLog:append") {
            slow = false;
            await new Promise((resolve) => {
                setTimeout(resolve, MINUTE);
            });
        }
        return await run();
    });
    const { abortController, log } = produce(daniel, { on });
    await log.append([text("a")]);
    const reader = readAll(daniel);
    slow = true;
    await during(2 * MINUTE, log.append([text("b")]));
    await log.close();

    expect(chunksOf(await during(1000, reader))).toStrictEqual([text("a"), text("b")]);
    expect(abortController.signal.aborted).toBeFalsy();
});

test("the heartbeat ends once it learns the reply was erased or stopped, whatever is written after", async () => {
    const { ctx, daniel, eraseThread, faulty, produce } = await setup();
    let beats = 0;
    const on = faulty(async (name, run) => {
        beats += name === "oriStreamLog:renew" ? 1 : 0;
        return await run();
    });
    const erased = produce(daniel, { on, runId: "erased", threadId: "gone" });
    await erased.log.append([text("a")]);
    await eraseThread("gone");
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(beats).toBe(1);

    const stopped = produce(daniel, { on, runId: "stopped" });
    await stopped.log.append([text("a")]);
    await cancelOriStream(ctx, { runId: "stopped", userId: daniel });
    await vi.advanceTimersByTimeAsync(2500);
    await stopped.log.append([text("b")]);
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(beats).toBe(2);
});

test("large chunks are read and erased within what one transaction may touch", async () => {
    const { attach, daniel, eraseThread, produce, readAll, rows, t } = await setup();
    const { log } = produce();
    const big = Array.from({ length: 5 }, () => text("x".repeat(500_000)));
    for (let batch = 0; batch < 8; batch += 1) {
        await log.append(big);
    }
    await log.close();
    await expect(readAll(daniel)).resolves.toHaveLength(40);

    await eraseThread("chat");
    await vi.advanceTimersByTimeAsync(1000);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    await expect(rows()).resolves.toStrictEqual({ chunks: 0, runs: 0 });
    await expect(attach(daniel).snapshot()).resolves.toStrictEqual([]);
});

test("a reader of a reply that never started gets an end", async () => {
    const { daniel, readAll } = await setup();
    const [reader] = await Promise.all([Promise.allSettled([readAll(daniel)]), vi.advanceTimersByTimeAsync(MINUTE)]);
    expect(reader[0]).toMatchObject({ reason: { reason: "expired" }, status: "rejected" });
});

test("a stop reaches a silent model within the heartbeat, and the log still ends", async () => {
    const { ctx, daniel, produce, readAll } = await setup();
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

    await cancelOriStream(ctx, { runId: "r", userId: daniel });
    await cancelOriStream(ctx, { runId: "r", userId: daniel });
    await vi.advanceTimersByTimeAsync(2100);
    expect(abortController.signal.aborted).toBeTruthy();

    const reader = readAll(daniel);
    await vi.advanceTimersByTimeAsync(1000);
    const stopped = chunksOf(await reader);
    expect(stopped.at(-1)).toMatchObject({ code: "aborted", type: "RUN_ERROR" });

    await cancelOriStream(ctx, { runId: "r", userId: daniel });
    expect(chunksOf(await readAll(daniel))).toStrictEqual(stopped);
});

test("a stop that arrives before its reply stops it at the first write", async () => {
    const { ctx, daniel, produce } = await setup();
    await cancelOriStream(ctx, { runId: "r", userId: daniel });
    const { abortController, log } = produce();
    await log.append([text("a")]);
    expect(abortController.signal.aborted).toBeTruthy();
    await log.append([text("b")]);
    await log.close();
    expect(chunksOf(await log.snapshot())).toStrictEqual([text("a"), text("b")]);
});

test("a repeated POST cannot write into a reply that already exists", async () => {
    const { produce } = await setup();
    const first = produce();
    await first.log.append([text("a")]);
    const second = produce();
    await expect(second.log.append([text("again")])).rejects.toThrow("cannot be stored");
    expect(second.abortController.signal.aborted).toBeTruthy();
    expect(chunksOf(await first.log.snapshot())).toStrictEqual([text("a")]);
});

test("a log is erased five minutes after its reply ends, however long the reply took", async () => {
    const { produce, rows, t } = await setup();
    const { log } = produce();
    await log.append(Array.from({ length: LONG }, () => text("a")));
    await vi.advanceTimersByTimeAsync(7 * MINUTE);
    await log.close();
    await vi.advanceTimersByTimeAsync(4 * MINUTE);
    await t.finishInProgressScheduledFunctions();
    await expect(rows()).resolves.toStrictEqual({ chunks: LONG, runs: 1 });
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    await t.finishInProgressScheduledFunctions();
    await expect(rows()).resolves.toStrictEqual({ chunks: 0, runs: 0 });
});

test("a log whose erase job was lost cannot be read past its time, and the sweep erases it", async () => {
    const { attach, ctx, daniel, loseJobs, produce, rows, t } = await setup();
    const { log } = produce();
    const [offset = ""] = await log.append([text("a"), text("b")]);
    await log.close();
    await loseJobs();
    await vi.advanceTimersByTimeAsync(6 * MINUTE);

    await expect(attach(daniel, offset).read(offset)[Symbol.asyncIterator]().next()).rejects.toThrow(
        "no longer available"
    );
    await ctx.runMutation(internal.oriStreamLog.sweep, {});
    await vi.advanceTimersByTimeAsync(1000);
    await t.finishInProgressScheduledFunctions();
    await expect(rows()).resolves.toStrictEqual({ chunks: 0, runs: 0 });
});

test("a dead reply is kept from its last sign of life, not from when someone noticed", async () => {
    const { attach, daniel, loseJobs, produceMortal, readAll } = await setup();
    const { kill, log } = produceMortal();
    await log.append([text("a")]);
    kill();
    await loseJobs();
    await vi.advanceTimersByTimeAsync(4 * MINUTE);
    await expect(during(1000, readAll(daniel))).resolves.toHaveLength(2);
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    await expect(attach(daniel).snapshot()).resolves.toStrictEqual([]);
});

test("erasing a chat closes its logs at once and leaves every other one", async () => {
    const { attach, daniel, eraseThread, produce, rows, stranger, t } = await setup();
    const live = produce(daniel, { runId: "live", threadId: "gone" });
    const other = produce(daniel, { runId: "other", threadId: "kept" });
    const theirs = produce(stranger, { runId: "theirs", threadId: "gone" });
    await live.log.append(Array.from({ length: 1200 }, () => text("a")));
    await Promise.all([other, theirs].map(({ log }) => log.append([text("a")])));

    await eraseThread("gone");
    await expect(attach(daniel, "-1", "live").snapshot()).resolves.toStrictEqual([]);
    await expect(live.log.append([text("b")])).rejects.toThrow("already ended");
    expect(live.abortController.signal.aborted).toBeTruthy();

    await vi.advanceTimersByTimeAsync(1000);
    await t.finishInProgressScheduledFunctions();
    await vi.advanceTimersByTimeAsync(1000);
    await t.finishInProgressScheduledFunctions();
    await expect(rows()).resolves.toStrictEqual({ chunks: 2, runs: 2 });
    await expect(attach(daniel, "-1", "other").snapshot()).resolves.toHaveLength(1);
    await expect(attach(stranger, "-1", "theirs").snapshot()).resolves.toHaveLength(1);
});

test("a message the server only starts on after its chat was deleted cannot open a log", async () => {
    const { eraseThread, produce, rows, stranger } = await setup();
    await eraseThread("chat");
    await vi.advanceTimersByTimeAsync(1000);
    const late = produce();
    await expect(late.log.append([text("a")])).rejects.toThrow("cannot be stored");
    expect(late.abortController.signal.aborted).toBeTruthy();
    await expect(rows()).resolves.toStrictEqual({ chunks: 0, runs: 0 });

    await expect(produce(undefined, { threadId: "another" }).log.append([text("b")])).resolves.toHaveLength(1);
    await expect(produce(stranger).log.append([text("b")])).resolves.toHaveLength(1);
});

test("deleting a person erases every log of theirs, and nothing writes one back", async () => {
    const { attach, daniel, eraseThread, produce, rows, stranger, t } = await setup();
    const live = produce(daniel, { runId: "long" });
    await live.log.append(Array.from({ length: 1200 }, () => text("a")));
    await produce(daniel, { runId: "short" }).log.append([text("a")]);
    await produce(stranger).log.append([text("a")]);
    await eraseThread("another");

    await t.run(({ db }) => db.insert("accountDeletionJobs", accountDeletionJob(daniel)));
    const eraseBatch = () => t.run((ctx) => Effect.runPromise(eraseOriStreams(ctx, daniel)));
    let batch = await eraseBatch();
    await expect(attach(daniel, "-1", "long").snapshot()).resolves.toStrictEqual([]);
    await expect(live.log.append([text("b")])).rejects.toThrow("already ended");
    // The rule account deletion follows before it goes on to its other tables.
    while (!batch.done || batch.removed > 0) {
        batch = await eraseBatch();
    }

    await expect(produce(daniel, { runId: "new" }).log.append([text("c")])).rejects.toThrow("cannot be stored");
    await expect(produce("no longer a user").log.append([text("c")])).rejects.toThrow("cannot be stored");
    await expect(rows()).resolves.toStrictEqual({ chunks: 1, runs: 1 });
    await expect(t.run(({ db }) => db.query("oriStreamErasures").collect())).resolves.toStrictEqual([]);
});
