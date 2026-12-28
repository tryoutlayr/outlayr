import { FunctionSpec, GroupSpec } from "@confect/core";
import * as Schema from "effect/Schema";
import * as Struct from "effect/Struct";

import { Id } from "./_generated/id";
import { ChangeOutcome } from "./tables/oriChatChanges";
import { RowKind } from "./tables/oriChatRows";
import { RunStatus } from "./tables/oriChatRuns";
import { ChatAbout } from "./tables/oriChats";

const ClientId = Schema.String.check(Schema.isMaxLength(200));

export const ChatSummary = Schema.Struct({
    /** What to call it while `title` is null. */
    about: Schema.NullOr(ChatAbout),
    lastActiveAt: Schema.Number,
    saved: Schema.Number,
    /** On the server's clock, like `before` of `removeAll`. */
    startedAt: Schema.Number,
    threadId: Schema.String,
    /** What someone typed, or the shop of a photo. Null while there is neither. */
    title: Schema.NullOr(Schema.String),
    waiting: Schema.Number,
});

/** Without `rowIds`: these travel with what the model reads. */
const Settled = Schema.Struct(Struct.omit(ChangeOutcome.fields, ["rowIds"]));

/** "unknown": at least one was not a change this chat proposed, and was left out. The others are recorded. */
const Recorded = Schema.Literals(["gone", "recorded", "unknown"]);

const thread = { threadId: ClientId, userId: Schema.String };

export const openRunArgs = {
    ...thread,
    /** The chat this request already read, or null when it saw none. */
    chatId: Schema.NullOr(Id("oriChats")),
    record: Schema.String,
    runId: ClientId,
    startedAt: Schema.Number,
    status: RunStatus,
};

export const saveRowsArgs = {
    about: Schema.NullOr(ChatAbout),
    asked: Schema.NullOr(Schema.String),
    changed: Schema.Array(
        Schema.Struct({ body: Schema.String, changeIds: Schema.Array(Schema.String), position: Schema.Number })
    ),
    chatId: Id("oriChats"),
    kind: RowKind,
    length: Schema.Number,
    revision: Schema.Number,
    title: Schema.NullOr(Schema.String),
    userId: Schema.String,
    /** Changes whose last mention this save takes away. */
    withdrawn: Schema.Array(Schema.String),
};

export default GroupSpec.make()
    .addFunction(
        FunctionSpec.publicQuery({ args: () => ({}), name: "latest", returns: () => Schema.NullOr(ChatSummary) })
    )
    .addFunction(FunctionSpec.publicPaginatedQuery({ item: () => ChatSummary, name: "list" }))
    .addFunction(
        FunctionSpec.publicQuery({
            args: () => ({ cursor: Schema.optional(Schema.NullOr(Schema.String)), threadId: ClientId }),
            name: "get",
            returns: () =>
                Schema.NullOr(
                    Schema.Struct({
                        ...ChatSummary.fields,
                        /** The person's last message. A phone that does not show it is behind another one. */
                        asked: Schema.NullOr(Schema.String),
                        /** Where older outcomes go on, or null. Only a chat with hundreds of changes has more. */
                        cursor: Schema.NullOr(Schema.String),
                        /** Newest change first. */
                        outcomes: Schema.Array(ChangeOutcome),
                    })
                ),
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
        /** For `before` of `removeAll`: a phone's own clock can be hours off. */
        FunctionSpec.publicMutation({ args: () => ({}), name: "serverTime", returns: () => Schema.Number })
    )
    .addFunction(
        /**
         * Erases every chat the person began before a moment, however late the call arrives. Safe to repeat. True once
         * none is left; until then the server goes on by itself.
         */
        FunctionSpec.publicMutation({
            args: () => ({
                before: Schema.Number,
                /** Only the chats of this guest, who asked and then signed in to the account that calls. */
                guestId: Schema.optional(ClientId),
                /** Who asked. Anyone else is refused. */
                userId: Schema.String,
            }),
            name: "removeAll",
            returns: () => Schema.Boolean,
        })
    )
    .addFunction(
        /**
         * For a person who kept only the account's ledger: erases the chats that guest brought, except those the person
         * went on in since. Safe to repeat, and at any later time.
         */
        FunctionSpec.publicMutation({
            args: () => ({ guestId: ClientId }),
            name: "removeGuestChats",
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
                }),
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            args: () => ({ ...thread, cursor: Schema.NullOr(Schema.String) }),
            name: "outcomes",
            returns: () => Schema.Struct({ cursor: Schema.NullOr(Schema.String), outcomes: Schema.Array(Settled) }),
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({ messageId: Schema.String, runId: Schema.String, userId: Schema.String }),
            name: "noteStop",
            /** Whether the person stopped the reply. */
            returns: () => Schema.Boolean,
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            args: () => thread,
            name: "stopped",
            /** The messages whose reply the person stopped. */
            returns: () => Schema.Array(Schema.String),
        })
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
                    Schema.Struct({ revision: Schema.Number, status: Schema.Literal("saved") }),
                    Schema.Struct({ status: Schema.Literals(["gone", "stale"]) }),
                ]),
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => openRunArgs,
            name: "openRun",
            returns: () => Schema.Struct({ chatId: Schema.NullOr(Id("oriChats")), record: Schema.String }),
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
        FunctionSpec.internalQuery({
            args: () => thread,
            name: "guestOf",
            /** Who a chat came from, or null when that was not a guest. */
            returns: () => Schema.NullOr(Schema.String),
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({ chatId: Id("oriChats"), kind: RowKind }),
            name: "trimChat",
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({ drainId: Id("oriChatDrains") }),
            name: "drainChat",
            returns: () => Schema.Null,
        })
    )
    .addFunction(FunctionSpec.internalMutation({ args: () => ({}), name: "resumeDrains", returns: () => Schema.Null }))
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({
                /** Only the chats that began before this. */
                before: Schema.optional(Schema.Number),
                /** Only the chats this guest brought. */
                fromGuest: Schema.optional(Schema.String),
                userId: Schema.String,
            }),
            name: "forgetUser",
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({ before: Schema.optional(Schema.Number), cursor: Schema.NullOr(Schema.String) }),
            name: "forgetIdleGuests",
            returns: () => Schema.Null,
        })
    );
