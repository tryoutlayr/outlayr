import { RUN_CANCEL_REASON, resolveResumeRunId } from "@tanstack/ai";
import type { StreamChunk, StreamDurability } from "@tanstack/ai";
import * as Schema from "effect/Schema";

import { internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import type { ActionCtx } from "../convex/_generated/server";
import { READ_BATCH } from "./oriStreamLog.spec";

// While the model is silent this is the only write, so it is also how long a stop can go unnoticed.
const HEARTBEAT_MS = 2000;
const POLL_MS = 150;
// A phone can ask for its reply while the POST that starts it is still loading the ledger.
const JOIN_GRACE_MS = 2000;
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

// SAFETY: only `append` writes this column, from a StreamChunk.
const parseChunk = (chunk: string) => JSON.parse(chunk) as StreamChunk;

type LogCtx = Pick<ActionCtx, "runMutation" | "runQuery">;

interface OriStreamOptions {
    request: Request;
    /** The signed-in person. Never one the request names. */
    userId: string;
    /** For the POST that can start a reply; leave it out on the GET. */
    writer?: {
        /** The one `chat()` and the response helper get too, so a stop reaches the model. */
        abortController: AbortController;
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

    let run: Id<"oriStreamRuns"> | null = null;
    let heartbeat: ReturnType<typeof setTimeout> | undefined;
    let closed = false;

    // A heartbeat still in flight at the end finds the run ended, which is no reason to stop anything.
    const stopModel = () => {
        if (!closed) {
            writer?.abortController.abort(RUN_CANCEL_REASON);
        }
    };

    const write = async (chunks: string[]): Promise<number> => {
        clearTimeout(heartbeat);
        if (run === null) {
            const opened =
                writer === undefined
                    ? null
                    : await ctx.runMutation(internal.oriStreamLog.open, {
                          chunks,
                          runId,
                          threadId: writer.threadId,
                          userId,
                      });
            if (opened === null) {
                stopModel();
                throw new StreamUnavailable({ reason: "refused" });
            }
            ({ run } = opened);
            if (opened.cancelled) {
                stopModel();
            }
            beatLater();
            return chunks.length;
        }
        const stored = await ctx.runMutation(internal.oriStreamLog.append, { chunks, run });
        if (stored === null) {
            stopModel();
            throw new StreamUnavailable({ reason: "ended" });
        }
        if (stored.cancelled) {
            stopModel();
        }
        beatLater();
        return stored.tail;
    };

    async function beat() {
        try {
            await write([]);
        } catch (error) {
            // A failed write is tried again; a run that is gone was already stopped by `write`.
            if (!(error instanceof StreamUnavailable)) {
                beatLater();
            }
        }
    }

    function beatLater() {
        clearTimeout(heartbeat);
        if (!closed) {
            heartbeat = setTimeout(beat, HEARTBEAT_MS);
        }
    }

    const page = (after: number) => ctx.runQuery(internal.oriStreamLog.read, { after, runId, userId });

    return {
        append: async (chunks) => {
            const tail = await write(chunks.map((chunk) => JSON.stringify(chunk)));
            return chunks.map((_, index) => offsetAt(runId, tail - chunks.length + index + 1));
        },
        close: async () => {
            closed = true;
            clearTimeout(heartbeat);
            if (run !== null) {
                await ctx.runMutation(internal.oriStreamLog.close, { run });
            }
        },
        read: async function* read(offset, signal) {
            let after = startOf(offset, runId);
            const giveUpAt = Date.now() + (offset === FROM_START ? JOIN_GRACE_MS : 0);
            for (;;) {
                // Convex tells a reader that left through the request alone; it never cancels the response body.
                if (signal?.aborted || request.signal.aborted) {
                    return;
                }
                // oxlint-disable-next-line no-await-in-loop -- each page starts where the previous one ended.
                const next = await page(after);
                if (next === null) {
                    if (Date.now() >= giveUpAt) {
                        throw new StreamUnavailable({ reason: "expired" });
                    }
                } else {
                    after = Math.min(after, next.tail);
                    for (const chunk of next.chunks) {
                        after += 1;
                        yield { chunk: parseChunk(chunk), offset: offsetAt(runId, after) };
                    }
                    if (next.chunks.length === READ_BATCH) {
                        continue;
                    }
                    if (next.ended) {
                        return;
                    }
                }
                // oxlint-disable-next-line no-await-in-loop -- the wait is what paces the polling.
                await (next !== null && next.leaseUntil < Date.now()
                    ? ctx.runMutation(internal.oriStreamLog.endAbandoned, { run: next.run })
                    : sleep(POLL_MS));
            }
        },
        resumeFrom: () => resume,
        snapshot: async () => {
            const stored: { chunk: StreamChunk; offset: string }[] = [];
            for (;;) {
                // oxlint-disable-next-line no-await-in-loop -- each page starts where the previous one ended.
                const next = await page(stored.length);
                for (const chunk of next?.chunks ?? []) {
                    stored.push({ chunk: parseChunk(chunk), offset: offsetAt(runId, stored.length + 1) });
                }
                if (next === null || next.chunks.length < READ_BATCH) {
                    return stored;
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
    await ctx.runMutation(internal.oriStreamLog.cancel, { runId, userId });
};
