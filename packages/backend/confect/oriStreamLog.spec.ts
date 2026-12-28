import { FunctionSpec, GroupSpec } from "@confect/core";
import * as Schema from "effect/Schema";

import { Id } from "./_generated/id";

export const READ_BATCH = 200;

const Chunks = Schema.Array(Schema.String);

// Every function here is internal and trusts its `userId`: the HTTP route signs the person in once per request, because
// checking the session on every append would be paid for by whoever waits for the words.
// Reusing the context is what makes an append cheap: loading the modules again would cost ten times the write itself.
export default GroupSpec.make({ experimental_reuseContext: true })
    .addFunction(
        FunctionSpec.internalMutation({
            name: "open",
            args: () => ({ chunks: Chunks, runId: Schema.String, threadId: Schema.String, userId: Schema.String }),
            /** Null refuses the run: its id was already used, or the account is being deleted. */
            returns: () => Schema.NullOr(Schema.Struct({ cancelled: Schema.Boolean, run: Id("oriStreamRuns") })),
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "append",
            args: () => ({ chunks: Chunks, run: Id("oriStreamRuns") }),
            /** Null when the run ended or was erased, so nothing was stored. */
            returns: () => Schema.NullOr(Schema.Struct({ cancelled: Schema.Boolean, tail: Schema.Number })),
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "close",
            args: () => ({ run: Id("oriStreamRuns") }),
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "cancel",
            args: () => ({ runId: Schema.String, userId: Schema.String }),
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "endAbandoned",
            args: () => ({ run: Id("oriStreamRuns") }),
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "expire",
            args: () => ({ run: Id("oriStreamRuns") }),
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "eraseThread",
            args: () => ({ threadId: Schema.String, userId: Schema.String }),
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            name: "read",
            args: () => ({ after: Schema.Number, runId: Schema.String, userId: Schema.String }),
            returns: () =>
                Schema.NullOr(
                    Schema.Struct({
                        chunks: Chunks,
                        ended: Schema.Boolean,
                        leaseUntil: Schema.Number,
                        run: Id("oriStreamRuns"),
                        tail: Schema.Number,
                    })
                ),
        })
    );
