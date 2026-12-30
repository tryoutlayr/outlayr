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
         * server finds the caller's own and leaves out any profile that is or was shared. Safe to repeat. Answers
         * the moment it goes by, never later than now, which is the one to ask `emptied` about.
         */
        FunctionSpec.publicMutation({
            args: () => ({
                /** On the server's clock. */
                before: Schema.Finite,
                /** The starting categories as the person's own language calls them. The rest are named in English. */
                starters: Schema.optional(
                    Schema.Array(
                        Schema.Struct({ id: Schema.String, name: Schema.String.check(Schema.isMaxLength(100)) })
                    ).check(Schema.isMaxLength(50))
                ),
                /** Who asked. Anyone else is refused, since by now another person may be signed in on that device. */
                userId: Schema.String,
            }),
            name: "erase",
            returns: () => Schema.Number,
        })
    )
    .addFunction(
        /**
         * Null until the ledgers are empty, which the server gets to by itself. Then the caller's profiles it left
         * alone. A bucket may still hold photos by then, which open for nobody, and a bank or Notion may still be
         * linked. Fails for an erase it never got. A query, because a mutation would conflict with the steps.
         */
        FunctionSpec.publicQuery({
            args: () => ({ before: Schema.Finite, userId: Schema.String }),
            name: "emptied",
            returns: () => Schema.NullOr(Schema.Array(Schema.String)),
        })
    )
    .addFunction(FunctionSpec.internalMutation({ args: () => Step, name: "step", returns: () => Schema.Null }))
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({ key: Schema.String, userId: Schema.String }),
            name: "dropPhoto",
            /** False when something still names it, and it stays. */
            returns: () => Schema.Boolean,
        })
    )
    .addFunction(
        FunctionSpec.internalAction({
            args: () => ({ keys: Schema.Array(Schema.String), userId: Schema.String }),
            name: "releasePhotos",
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            args: () => ({}),
            name: "duePhotos",
            returns: () => Schema.Array(Schema.Struct({ key: Schema.String, userId: Schema.String })),
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({ key: Schema.String }),
            name: "forgetPhoto",
            returns: () => Schema.Null,
        })
    )
    .addFunction(FunctionSpec.internalAction({ args: () => ({}), name: "endPhotos", returns: () => Schema.Null }))
    .addFunction(
        FunctionSpec.internalQuery({
            args: () => Step,
            name: "heldServices",
            /** Without the bank connections a newer link shares, which stay open. */
            returns: () => Schema.NullOr(Schema.Struct({ ...Services, attempts: Schema.Number })),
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
