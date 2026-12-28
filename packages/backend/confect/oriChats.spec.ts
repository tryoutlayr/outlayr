import { FunctionSpec, GroupSpec } from "@confect/core";
import * as Schema from "effect/Schema";
import * as Struct from "effect/Struct";

import { Id } from "./_generated/id";
import { CaptureAdmission } from "./receiptScan.spec";
import { ChangeOutcome } from "./tables/oriChatChanges";
import { RowKind } from "./tables/oriChatRows";
import { RunStatus } from "./tables/oriChatRuns";
import { ChatAbout } from "./tables/oriChats";

const ClientId = Schema.String.check(Schema.isMaxLength(200));

export const ChatSummary = Schema.Struct({
    /** What to call it while `title` is null. */
    about: Schema.NullOr(ChatAbout),
    lastActiveAt: Schema.Number,
    /** The profile its changes are for. Null for the personal one. */
    profileId: Schema.NullOr(Schema.String),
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

export const acceptArgs = {
    ...thread,
    /** The words as a row of the chat, so they are in it before anything else can go wrong. */
    message: Schema.String,
    messageId: ClientId,
    /** The profile open on the phone. Null for the personal one. */
    profileId: Schema.NullOr(ClientId),
    runId: ClientId,
    title: Schema.NullOr(Schema.String),
};

const Run = { run: Id("oriChatRuns") };

export const saveRowsArgs = {
    ...Run,
    about: Schema.NullOr(ChatAbout),
    /**
     * Set when these rows hold the finished answer: whether it is worth a capture, and the changes it replaced. Stored
     * and paid for in one step, so nobody pays for an answer that was lost.
     */
    answer: Schema.NullOr(Schema.Struct({ dropped: Schema.Array(Schema.String), useful: Schema.Boolean })),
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
        FunctionSpec.publicQuery({
            args: () => ({ profileId: Schema.NullOr(ClientId) }),
            name: "latest",
            returns: () => Schema.NullOr(ChatSummary),
        })
    )
    .addFunction(
        FunctionSpec.publicPaginatedQuery({
            /** Without a profile, the chats of all of them. */
            args: () => ({ profileId: Schema.optional(Schema.NullOr(ClientId)) }),
            item: () => ChatSummary,
            name: "list",
        })
    )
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
            args: () => acceptArgs,
            name: "accept",
            /**
             * "busy": another reply is being written, so this message waits. "settled": this request, or another for
             * the same message, already ended, or the chat went on after it. The saved chat says how. "gone": the chat
             * was deleted.
             */
            returns: () =>
                Schema.Union([
                    Schema.Struct({
                        ...Run,
                        chatId: Id("oriChats"),
                        record: Schema.String,
                        status: Schema.Literal("accepted"),
                    }),
                    Schema.Struct({ status: Schema.Literals(["busy", "gone", "invalid", "settled"]) }),
                ]),
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({
                ...Run,
                /** Digest of the ledger and the chat the words were read against. */
                context: Schema.String,
                said: Schema.String,
                takeId: Schema.String,
                takeThreadId: Schema.String,
            }),
            name: "spendTake",
            /** Null when there is no such take. `adopts` is the answer a preview already has, or is about to. */
            returns: () =>
                Schema.NullOr(
                    Schema.Union([Schema.Struct({ adopts: Schema.NullOr(Id("voiceTurns")) }), Schema.Literal("gone")])
                ),
        })
    )
    .addFunction(
        /** Reserves the capture of an accepted message. "gone": its chat was deleted since, or its run ended. */
        FunctionSpec.internalMutation({
            args: () => Run,
            name: "admit",
            returns: () => Schema.Union([CaptureAdmission, Schema.Literal("gone")]),
        })
    )
    .addFunction(
        /** For a message that was accepted and then refused. It leaves nothing behind. */
        FunctionSpec.internalMutation({ args: () => Run, name: "withdraw", returns: () => Schema.Null })
    )
    .addFunction(
        /** Closes a run its process left open. Harmless for one that ended. */
        FunctionSpec.internalMutation({ args: () => Run, name: "end", returns: () => Schema.Null })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            args: () => thread,
            name: "deadRun",
            /** The run a dead process left open in the chat, if any. */
            returns: () => Schema.NullOr(Id("oriChatRuns")),
        })
    )
    .addFunction(
        /** Declares the reply dead if its process is gone, and looks again later while it is not. */
        FunctionSpec.internalMutation({
            args: () => ({ ...Run, again: Schema.optional(Schema.Boolean) }),
            name: "bury",
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            args: () => thread,
            name: "replies",
            returns: () =>
                Schema.Struct({
                    running: Schema.NullOr(Schema.Struct({ messageId: Schema.String, runId: Schema.String })),
                    /** The messages whose reply the person stopped. */
                    stopped: Schema.Array(Schema.String),
                }),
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
