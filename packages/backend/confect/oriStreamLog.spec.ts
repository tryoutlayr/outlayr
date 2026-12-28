import { FunctionSpec, GroupSpec } from "@confect/core";
import * as Schema from "effect/Schema";

import { Id } from "./_generated/id";

const Batch = {
    /** Counts up from 0, so a batch sent again is recognized. */
    batch: Schema.Number,
    chunks: Schema.Array(Schema.String),
    /** The reply cannot go on after these chunks. */
    finished: Schema.Boolean,
};
const Run = { run: Id("oriStreamRuns") };

// Every function here is internal and trusts its `userId`: the HTTP route signs the person in once per request, because
// checking the session on every append would be paid for by whoever waits for the words.
// Reusing the context is what makes an append cheap: loading the modules again would cost ten times the write itself.
export default GroupSpec.make({ experimental_reuseContext: true })
    .addFunction(
        FunctionSpec.internalMutation({
            name: "open",
            args: () => ({
                ...Batch,
                runId: Schema.String,
                /** When the request began, to refuse one that a deleted chat overtook. */
                startedAt: Schema.Number,
                threadId: Schema.String,
                userId: Schema.String,
                writer: Schema.String,
            }),
            /** Null refuses the run: its id was already used, or its chat or account is gone. */
            returns: () => Schema.NullOr(Schema.Struct({ ...Run, cancelled: Schema.Boolean, tail: Schema.Number })),
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "append",
            args: () => ({ ...Batch, ...Run }),
            /** Null when the run ended or was erased, so nothing was stored. */
            returns: () => Schema.NullOr(Schema.Struct({ cancelled: Schema.Boolean, tail: Schema.Number })),
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "renew",
            args: () => Run,
            returns: () => Schema.NullOr(Schema.Struct({ cancelled: Schema.Boolean })),
        })
    )
    .addFunction(FunctionSpec.internalMutation({ name: "close", args: () => Run, returns: () => Schema.Null }))
    .addFunction(
        FunctionSpec.internalMutation({
            name: "cancel",
            args: () => ({ runId: Schema.String, userId: Schema.String }),
            returns: () => Schema.Null,
        })
    )
    .addFunction(FunctionSpec.internalMutation({ name: "endAbandoned", args: () => Run, returns: () => Schema.Null }))
    .addFunction(
        FunctionSpec.internalMutation({
            name: "eraseThread",
            args: () => ({ erasedAt: Schema.Number, threadId: Schema.String, userId: Schema.String }),
            returns: () => Schema.Null,
        })
    )
    .addFunction(FunctionSpec.internalMutation({ name: "purge", args: () => Run, returns: () => Schema.Null }))
    .addFunction(FunctionSpec.internalMutation({ name: "sweep", args: () => ({}), returns: () => Schema.Null }))
    .addFunction(
        FunctionSpec.internalQuery({
            name: "read",
            args: () => ({ after: Schema.Number, runId: Schema.String, userId: Schema.String }),
            returns: () =>
                Schema.NullOr(
                    Schema.Struct({
                        ...Run,
                        chunks: Schema.Array(Schema.String),
                        ended: Schema.Boolean,
                        leaseUntil: Schema.Number,
                        /** The page is full: ask again before trusting `ended`. */
                        more: Schema.Boolean,
                        tail: Schema.Number,
                    })
                ),
        })
    );
