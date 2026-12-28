import { RUN_CANCEL_REASON, resolveResumeRunId } from "@tanstack/ai";
import type { StreamChunk, StreamDurability } from "@tanstack/ai";
import * as Schema from "effect/Schema";

import { internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import type { ActionCtx } from "../convex/_generated/server";

// While the model is silent this is the only write, so it is also how long a stop can go unnoticed.
const HEARTBEAT_MS = 2000;
const POLL_MS = 150;
/** Where the wait settles while nothing new comes. It is also the most a resumed reader adds to the next word. */
const IDLE_POLL_MS = 500;
// A phone can ask for its reply while the POST that starts it is still checking consent and limits.
const JOIN_GRACE_MS = 10_000;
const RETRY_AFTER_MS = [100, 400, 1500];
const MAX_RUN_ID = 200;

// The response helper's `durability.batchWaitMs`. A write takes about 15 ms: the default 50 is felt in the words, and
// 0 writes each word alone, which made a fast model's reply five times longer.
export const ORI_STREAM_BATCH_WAIT_MS = 10;

const FROM_START = "-1";
const FROM_NOW = "now";

/** The phone sent a run id or an offset this log never gave out: answer 400. */
export class BadStreamRequest extends Schema.TaggedError<BadStreamRequest>()("BadStreamRequest", {
    reason: Schema.Literals(["offset", "runId"]),
}) {
    override get message(): string {
        return this.reason === "runId" ? "X-Run-Id or ?runId is missing or too long" : "Unknown stream offset";
    }
}

export class StreamUnavailable extends Schema.TaggedError<StreamUnavailable>()("StreamUnavailable", {
    reason: Schema.Literals(["ended", "expired", "refused"]),
}) {
    override get message(): string {
        return {
            ended: "This reply already ended",
            expired: "This reply is no longer available",
            refused: "This reply cannot be stored",
        }[this.reason];
    }
}

const offsetAt = (runId: string, seq: number) => `${encodeURIComponent(runId)}:${seq}`;

function seqOf(offset: string, runId: string): number {
    const separator = offset.lastIndexOf(":");
    const seq = Number(offset.slice(separator + 1));
    if (offset.slice(0, separator) !== encodeURIComponent(runId) || !Number.isSafeInteger(seq) || seq < 1) {
        throw new BadStreamRequest({ reason: "offset" });
    }
    return seq;
}

function startOf(offset: string, runId: string): number {
    if (offset === FROM_START) {
        return 0;
    }
    return offset === FROM_NOW ? Number.MAX_SAFE_INTEGER : seqOf(offset, runId);
}

const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
        setTimeout(resolve, ms);
    });

/** Every call here can be repeated: the log recognizes a batch it already has. */
async function retried<A>(call: () => Promise<A>, [wait, ...later] = RETRY_AFTER_MS): Promise<A> {
    try {
        return await call();
    } catch (error) {
        if (wait === undefined) {
            throw error;
        }
        await sleep(wait);
        return await retried(call, later);
    }
}

// The library's own rule, `isFinalRunTerminal`, which it does not export: an agent loop finishes once per model turn.
function endsReply(chunk: StreamChunk): boolean {
    if (chunk.type !== "RUN_FINISHED") {
        return chunk.type === "RUN_ERROR";
    }
    const tanstack = chunk.metadata?.["tanstack"];
    return (
        chunk.outcome?.type === "interrupt" ||
        tanstack?.loopStopped === true ||
        (chunk.finishReason === undefined ? tanstack?.finishReason : chunk.finishReason) !== "tool_calls"
    );
}

// SAFETY: only `append` writes this column, from a StreamChunk.
const parseChunk = (chunk: string) => JSON.parse(chunk) as StreamChunk;

interface Batch {
    readonly batch: number;
    readonly chunks: string[];
    readonly finished: boolean;
}

type LogCtx = Pick<ActionCtx, "runMutation" | "runQuery">;

interface OriStreamOptions {
    request: Request;
    /** The signed-in person. Never one the request names. */
    userId: string;
    /** For the POST that can start a reply; leave it out on the GET. */
    writer?: {
        /** The one `chat()` and the response helper get too, so a stop reaches the model. */
        abortController: AbortController;
        /**
         * `Date.now()` on the route's first line: a chat deleted since then refuses this reply. Without it, a deletion
         * while the route still reads a photo from the body goes unnoticed.
         */
        startedAt?: number;
        threadId: string;
    };
}

/**
 * Stores one reply so a phone that lost it continues where it stopped. The client reconnects by repeating its POST with
 * `Last-Event-ID`: when `resumeFrom()` is not null, answer from the log before charging or saving anything.
 */
export function oriStreamLog(ctx: LogCtx, { request, userId, writer }: OriStreamOptions): StreamDurability {
    const runId = resolveResumeRunId(request);
    if (runId === null || runId.length > MAX_RUN_ID) {
        throw new BadStreamRequest({ reason: "runId" });
    }
    // `||` because an empty header or parameter names no offset.
    const resume = request.headers.get("Last-Event-ID") || new URL(request.url).searchParams.get("offset") || null;
    if (resume !== null) {
        startOf(resume, runId);
    }

    const startedAt = writer?.startedAt ?? Date.now();
    const writerId = crypto.randomUUID();
    let run: Id<"oriStreamRuns"> | null = null;
    let batches = 0;
    let heartbeat: ReturnType<typeof setTimeout> | undefined;
    let closed = false;
    let stopped = false;

    /** Every write says whether the reply should go on: null when its run is gone. */
    const heed = (answer: { readonly cancelled: boolean } | null) => {
        if (answer !== null && !answer.cancelled) {
            return;
        }
        stopped = true;
        clearTimeout(heartbeat);
        // A heartbeat still in flight at the end finds the run ended, which is no reason to stop anything.
        if (!closed) {
            writer?.abortController.abort(RUN_CANCEL_REASON);
        }
    };

    // Beats on its own clock, never waiting for a write in progress: a slow one must not look like a dead writer.
    function keepAlive() {
        clearTimeout(heartbeat);
        if (run !== null && !closed && !stopped) {
            heartbeat = setTimeout(beat, HEARTBEAT_MS, run);
        }
    }

    async function beat(live: Id<"oriStreamRuns">) {
        keepAlive();
        try {
            heed(await ctx.runMutation(internal.oriStreamLog.renew, { run: live }));
        } catch {
            // The next one is due long before the lease runs out.
        }
    }

    const openWith = async (batch: Batch) => {
        if (writer === undefined) {
            return null;
        }
        const { threadId } = writer;
        const opened = await retried(() =>
            ctx.runMutation(internal.oriStreamLog.open, {
                ...batch,
                runId,
                startedAt,
                threadId,
                userId,
                writer: writerId,
            })
        );
        run = opened?.run ?? null;
        return opened;
    };

    const write = async (batch: Batch) => {
        const live = run;
        const stored = await (live === null
            ? openWith(batch)
            : retried(() => ctx.runMutation(internal.oriStreamLog.append, { ...batch, run: live })));
        heed(stored);
        if (stored === null) {
            throw new StreamUnavailable({ reason: live === null ? "refused" : "ended" });
        }
        keepAlive();
        return stored.tail;
    };

    const page = (after: number) => retried(() => ctx.runQuery(internal.oriStreamLog.read, { after, runId, userId }));

    /** Until the deadline, a read that failed counts as a reply that has not opened yet. */
    const pageBy = async (deadline: number, after: number) => {
        try {
            return await page(after);
        } catch (error) {
            if (Date.now() >= deadline) {
                throw error;
            }
            return null;
        }
    };

    return {
        append: async (chunks) => {
            const batch = batches;
            batches += 1;
            const tail = await write({
                batch,
                chunks: chunks.map((chunk) => JSON.stringify(chunk)),
                finished: chunks.some(endsReply),
            });
            return chunks.map((_, index) => offsetAt(runId, tail - chunks.length + index + 1));
        },
        close: async () => {
            closed = true;
            clearTimeout(heartbeat);
            const live = run;
            if (live !== null) {
                await retried(() => ctx.runMutation(internal.oriStreamLog.close, { run: live }));
            }
        },
        read: async function* read(offset, signal) {
            let after = startOf(offset, runId);
            let giveUpAt = Date.now() + (offset === FROM_START ? JOIN_GRACE_MS : 0);
            let wait = POLL_MS;
            for (;;) {
                // Convex tells a reader that left through the request alone; it never cancels the response body.
                if (signal?.aborted || request.signal.aborted) {
                    return;
                }
                // oxlint-disable-next-line no-await-in-loop -- each page starts where the previous one ended.
                const next = await pageBy(giveUpAt, after);
                if (next === null) {
                    if (Date.now() >= giveUpAt) {
                        throw new StreamUnavailable({ reason: "expired" });
                    }
                } else {
                    // Once seen, a run that is missing was erased.
                    giveUpAt = 0;
                    after = Math.min(after, next.tail);
                    for (const chunk of next.chunks) {
                        after += 1;
                        yield { chunk: parseChunk(chunk), offset: offsetAt(runId, after) };
                    }
                    if (next.more) {
                        continue;
                    }
                    if (next.ended) {
                        return;
                    }
                }
                wait = next !== null && next.chunks.length > 0 ? POLL_MS : Math.min(wait * 1.5, IDLE_POLL_MS);
                // oxlint-disable-next-line no-await-in-loop -- the wait is what paces the polling.
                await (next !== null && next.leaseUntil < Date.now()
                    ? retried(() => ctx.runMutation(internal.oriStreamLog.endAbandoned, { run: next.run }))
                    : sleep(wait));
            }
        },
        resumeFrom: () => resume,
        snapshot: async () => {
            const stored: { chunk: StreamChunk; offset: string }[] = [];
            let tail = Number.POSITIVE_INFINITY;
            for (;;) {
                // oxlint-disable-next-line no-await-in-loop -- each page starts where the previous one ended.
                const next = await page(stored.length);
                // What was stored when it was called: the writer may add more between two pages.
                tail = Math.min(tail, next?.tail ?? 0);
                for (const chunk of next?.chunks ?? []) {
                    stored.push({ chunk: parseChunk(chunk), offset: offsetAt(runId, stored.length + 1) });
                }
                if (next === null || !next.more || stored.length >= tail) {
                    return stored.slice(0, tail);
                }
            }
        },
    };
}

/** Stops a reply. Harmless when it already stopped, ended, or belongs to someone else. */
export const cancelOriStream = async (
    ctx: Pick<ActionCtx, "runMutation">,
    { runId, userId }: { runId: string; userId: string }
) => {
    if (runId.length === 0 || runId.length > MAX_RUN_ID) {
        throw new BadStreamRequest({ reason: "runId" });
    }
    await retried(() => ctx.runMutation(internal.oriStreamLog.cancel, { runId, userId }));
};
