import { DAY, HOUR, RateLimiter } from "@convex-dev/rate-limiter";
import { vOnCompleteValidator, Workpool } from "@convex-dev/workpool";
import { resolveTextModel } from "@outlayr/ai/model";
import { route } from "@outlayr/model-router/route";
import { v } from "convex/values";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { components, internal } from "../convex/_generated/api";
import { internalAction, internalMutation } from "../convex/_generated/server";
import type { ActionCtx, MutationCtx } from "../convex/_generated/server";
import type { Id } from "./_generated/id";
import { openEmail, readEmail } from "./emailReader";
import { addressOf, domainOf, knownBank } from "./lib/bankEmailSender";
import type { EmailRead } from "./lib/emailRead";
import { fixedBurst } from "./lib/limits";
import { runEdge, runTransactionEdge } from "./lib/runEdge";

export const pool = new Workpool(components.bankEmailPool, {
    defaultRetryBehavior: { base: 3, initialBackoffMs: 30_000, maxAttempts: 4 },
    maxParallelism: 5,
    retryActionsByDefault: true,
});

export const limiter = new RateLimiter(components.rateLimiter, {
    bankEmailAddress: fixedBurst("bankEmailAddress", false),
    bankEmailKnown: fixedBurst("bankEmailKnown", false),
    bankEmailOther: fixedBurst("bankEmailOther", false),
    bankEmailRead: fixedBurst("bankEmailRead", false),
    // The ceilings for everyone together. Sharded, because one counter would conflict under load.
    bankEmailGlobal: { kind: "fixed window", period: HOUR, rate: 5000, shards: 10 },
    bankEmailReadGlobal: { kind: "fixed window", period: DAY, rate: 20_000, shards: 10 },
});

/** What `openEmail` in the reader returns. */
export interface OpenedEmail {
    readonly date: number | null;
    /** Who forwarded it by hand, or null. When set, the rest describes an inner email anyone could have typed. */
    readonly forwardedBy: string | null;
    /** Text for display, usually `Name <address>`. */
    readonly from: string;
    readonly subject: string;
    readonly text: string;
}

/** What `readEmail` in the reader returns. */
export type EmailReadResult<Read> =
    | { readonly read: null; readonly status: "invalidResponse" | "providerError" }
    | { readonly read: Read; readonly status: "ok" };

export interface Filing<Read> {
    readonly bank: string;
    readonly messageKey: string;
    readonly read: Read;
    readonly sentAt: number;
    /** `unverified` when the bank is only what a hand-forwarded email claims. */
    readonly trust: "unverified" | "verified";
    readonly userId: string;
}

/** What `emailFiling.fileEmailRead` returns. */
export type Filed =
    | { readonly entryId: string | null; readonly kind: "linked" }
    | { readonly entryId: string; readonly kind: "filed" }
    | { readonly kind: "done" | "held" | "joined" | "undone" }
    | { readonly kind: "skipped"; readonly reason: string };

/** Worth another attempt. It says nothing more, because the reason can quote the email. */
export class BankEmailStepFailed extends Schema.TaggedError<BankEmailStepFailed>()("BankEmailStepFailed", {}) {}

/**
 * The reader and the filing, which live in their own modules. `file` must accept the
 * same `messageKey` twice, because a retry can repeat it.
 */
export interface BankEmailPipeline<Read> {
    readonly file: (ctx: JobCtx, filing: Filing<Read>) => Effect.Effect<Filed, BankEmailStepFailed>;
    /** Null when the message cannot be parsed. */
    readonly open: (raw: Uint8Array) => Effect.Effect<OpenedEmail | null, BankEmailStepFailed>;
    readonly read: (
        ctx: JobCtx,
        email: OpenedEmail,
        userId: string
    ) => Effect.Effect<EmailReadResult<Read>, BankEmailStepFailed>;
}

type JobCtx = Pick<ActionCtx, "meta" | "runAction" | "runMutation" | "runQuery" | "scheduler">;

// Not wrapped in `traceModel`: a trace carries the prompt, which here is the email.
const connected: BankEmailPipeline<EmailRead> = {
    file: (ctx, filing) => Effect.promise(() => ctx.runMutation(internal.emailFiling.fileEmailRead, filing)),
    open: (raw) => openEmail(raw),
    read: Effect.fn("BankEmail.read")(
        function* read(_: JobCtx, email: OpenedEmail) {
            const model = yield* resolveTextModel(route({ feature: "email_read" }));
            return Option.isNone(model)
                ? { read: null, status: "providerError" as const }
                : yield* readEmail(model.value, email);
        },
        Effect.mapError(() => new BankEmailStepFailed())
    ),
};

type Ending = "dropped" | "failed" | "filed" | "held" | "matched" | "noEntry";

function endingOf(filed: Filed): Ending {
    switch (filed.kind) {
        case "filed":
        case "held": {
            return filed.kind;
        }
        case "skipped": {
            if (filed.reason === "deleting") {
                return "dropped";
            }
            // The ledger has not synced yet. The email cannot be kept until it does.
            return filed.reason === "noLedger" ? "failed" : "noEntry";
        }
        default: {
            return "matched";
        }
    }
}

// Even a crash in here can quote the email, so only the step's name reaches the logs and the workpool.
const step = <A>(name: string, effect: Effect.Effect<A, BankEmailStepFailed>) =>
    effect.pipe(Effect.catchCause(() => Effect.die(new Error(`[bank email] ${name} failed`))));

export const processMessage: <Read>(
    ctx: JobCtx,
    messageId: Id<"bankEmailMessages">,
    pipeline: BankEmailPipeline<Read>
) => Effect.Effect<null> = Effect.fn("BankEmail.process")(function* processMessage<Read>(
    ctx: JobCtx,
    messageId: Id<"bankEmailMessages">,
    pipeline: BankEmailPipeline<Read>
) {
    const finish = (status: Ending, entryId: string | null = null) =>
        Effect.promise(() => ctx.runMutation(internal.bankEmail.finish, { entryId, messageId, status }));
    const job = yield* Effect.promise(() => ctx.runQuery(internal.bankEmail.job, { messageId }));
    if (job === null) {
        return yield* finish("dropped");
    }
    const email = yield* step("open", pipeline.open(new Uint8Array(job.raw)));
    if (email === null) {
        return yield* finish("failed");
    }
    if (job.bank === null && email.forwardedBy === null) {
        // The user wrote to their own address: there is no bank email in it.
        return yield* finish("noEntry");
    }
    const sentAt = email.date ?? job.receivedAt;
    const result = yield* step("read", pipeline.read(ctx, { ...email, date: sentAt }, job.userId));
    if (result.status !== "ok") {
        // Both can pass on another try, which the pool makes a few times before it gives up.
        return yield* Effect.die(new Error(`[bank email] read failed: ${result.status}`));
    }
    // The model can take a while, and the user may have turned this off or deleted the account meanwhile.
    if (!(yield* Effect.promise(() => ctx.runQuery(internal.bankEmail.stillWanted, { messageId })))) {
        return yield* finish("dropped");
    }
    const claimed = addressOf(email.from);
    const claimedBank = claimed === null ? "" : (knownBank(claimed) ?? domainOf(claimed));
    const filed = yield* step(
        "file",
        pipeline.file(ctx, {
            bank: email.forwardedBy === null ? (job.bank ?? claimedBank) : claimedBank,
            messageKey: job.key,
            read: result.read,
            sentAt,
            trust: email.forwardedBy === null ? "verified" : "unverified",
            userId: job.userId,
        })
    );
    return yield* finish(endingOf(filed), "entryId" in filed ? filed.entryId : null);
});

export const work = internalAction({
    args: { messageId: v.id("bankEmailMessages") },
    handler: (ctx, { messageId }) => runEdge(processMessage(ctx, messageId, connected)),
    returns: v.null(),
});

// Typed by hand: this group's own functions are part of `internal`.
const failUnsettled: (ctx: MutationCtx, messageId: Id<"bankEmailMessages">) => Effect.Effect<null> = Effect.fn(
    "BankEmail.settled"
)(function* failUnsettled(ctx: MutationCtx, messageId: Id<"bankEmailMessages">) {
    return yield* Effect.promise(() =>
        ctx.runMutation(internal.bankEmail.finish, { entryId: null, messageId, status: "failed" })
    );
});

export const settled = internalMutation({
    args: vOnCompleteValidator(v.object({ messageId: v.id("bankEmailMessages") })),
    handler: (ctx, { context }) => runTransactionEdge(failUnsettled(ctx, context.messageId)),
    returns: v.null(),
});
