import { FunctionSpec, GroupSpec } from "@confect/core";
import * as Schema from "effect/Schema";
import * as Struct from "effect/Struct";

import { Id } from "./_generated/id";
import { ChangeOutcome } from "./tables/oriChatChanges";
import { RowKind } from "./tables/oriChatRows";
import { RunStatus } from "./tables/oriChatRuns";

const ClientId = Schema.String.check(Schema.isMaxLength(200));

export const ChatSummary = Schema.Struct({
    lastActiveAt: Schema.Number,
    saved: Schema.Number,
    threadId: Schema.String,
    /** Null until someone types something, such as after a first message that was only a photo. */
    title: Schema.NullOr(Schema.String),
    waiting: Schema.Number,
});

/** Without `rowIds`: these travel with what the model reads. */
const Settled = Schema.Struct(Struct.omit(ChangeOutcome.fields, ["rowIds"]));

const Recorded = Schema.Literals(["gone", "recorded"]);

const thread = { threadId: Schema.String, userId: Schema.String };

export const saveRowsArgs = {
    ...thread,
    /** The chat this request already read or created, or null when it saw none. */
    chatId: Schema.NullOr(Id("oriChats")),
    changed: Schema.Array(
        Schema.Struct({ body: Schema.String, changeIds: Schema.Array(Schema.String), position: Schema.Number })
    ),
    kind: RowKind,
    length: Schema.Number,
    revision: Schema.Number,
    /** The run this request opened. Only a run that still exists may create the chat. */
    runId: Schema.NullOr(Schema.String),
    storedLength: Schema.Number,
    title: Schema.NullOr(Schema.String),
};

export default GroupSpec.make()
    .addFunction(
        FunctionSpec.publicQuery({ args: () => ({}), name: "latest", returns: () => Schema.NullOr(ChatSummary) })
    )
    .addFunction(FunctionSpec.publicPaginatedQuery({ item: () => ChatSummary, name: "list" }))
    .addFunction(
        FunctionSpec.publicQuery({
            args: () => ({ threadId: ClientId }),
            name: "get",
            returns: () =>
                Schema.NullOr(Schema.Struct({ ...ChatSummary.fields, outcomes: Schema.Array(ChangeOutcome) })),
        })
    )
    .addFunction(
        FunctionSpec.publicMutation({
            args: () => ({ threadId: ClientId }),
            name: "remove",
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.publicMutation({
            args: () => ({
                outcomes: Schema.Array(ChangeOutcome).check(Schema.isMaxLength(200)),
                threadId: ClientId,
            }),
            name: "reportOutcomes",
            returns: () => Recorded,
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            args: () => ({ ...thread, cursor: Schema.NullOr(Schema.String), kind: RowKind }),
            name: "loadRows",
            returns: () =>
                Schema.Struct({
                    bodies: Schema.Array(Schema.String),
                    chatId: Schema.NullOr(Id("oriChats")),
                    cursor: Schema.NullOr(Schema.String),
                    revision: Schema.Number,
                    /** Only on the first page of messages. */
                    settled: Schema.Array(Settled),
                }),
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({ args: () => thread, name: "outcomes", returns: () => Schema.Array(Settled) })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({ ...thread, outcomes: Schema.Array(ChangeOutcome) }),
            name: "recordOutcomes",
            returns: () => Recorded,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => saveRowsArgs,
            name: "saveRows",
            returns: () =>
                Schema.Union([
                    Schema.Struct({ chatId: Id("oriChats"), revision: Schema.Number, status: Schema.Literal("saved") }),
                    Schema.Struct({ status: Schema.Literals(["gone", "stale"]) }),
                ]),
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({ ...thread, record: Schema.String, runId: Schema.String, status: RunStatus }),
            name: "openRun",
            returns: () => Schema.String,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({
                patch: Schema.String,
                runId: Schema.String,
                status: Schema.optional(RunStatus),
                userId: Schema.String,
            }),
            name: "updateRun",
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            args: () => ({ runId: Schema.String, userId: Schema.String }),
            name: "getRun",
            returns: () => Schema.NullOr(Schema.String),
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            args: () => thread,
            name: "activeRun",
            returns: () => Schema.NullOr(Schema.String),
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({ ...thread, chatId: Id("oriChats") }),
            name: "drainChat",
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({ userId: Schema.String }),
            name: "forgetUser",
            returns: () => Schema.Null,
        })
    );
