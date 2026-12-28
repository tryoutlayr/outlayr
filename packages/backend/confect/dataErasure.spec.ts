import { FunctionSpec, GroupSpec } from "@confect/core";
import * as Schema from "effect/Schema";

import { Id } from "./_generated/id";
import { HeldBank } from "./tables/dataErasures";

const Step = { jobId: Id("dataErasures"), run: Schema.Number };

const Services = { banks: Schema.Array(HeldBank), notionTokens: Schema.Array(Schema.String) };

export default GroupSpec.make()
    .addFunction(
        /**
         * Erases everything the caller had before a moment, however late the call arrives. It takes no ledger: the
         * server finds the caller's own and leaves out any profile that is or was shared. Safe to repeat. Null
         * until the ledgers are empty, which the server gets to by itself. Then the caller's profiles it left alone.
         */
        FunctionSpec.publicMutation({
            args: () => ({
                /** On the server's clock. */
                before: Schema.Number,
            }),
            name: "erase",
            returns: () => Schema.NullOr(Schema.Array(Schema.String)),
        })
    )
    .addFunction(FunctionSpec.internalMutation({ args: () => Step, name: "step", returns: () => Schema.Null }))
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({ key: Schema.String, userId: Schema.String }),
            name: "dropPhoto",
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            args: () => Step,
            name: "heldServices",
            /** Without the bank connections a newer link shares, which stay open. */
            returns: () => Schema.NullOr(Schema.Struct(Services)),
        })
    )
    .addFunction(FunctionSpec.internalAction({ args: () => Step, name: "endServices", returns: () => Schema.Null }))
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({ ...Step, ...Services }),
            name: "keepServices",
            returns: () => Schema.Null,
        })
    )
    .addFunction(FunctionSpec.internalMutation({ args: () => ({}), name: "resume", returns: () => Schema.Null }));
