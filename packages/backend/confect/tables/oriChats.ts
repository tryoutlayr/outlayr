import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

/** `length` is how many rows count. Rows past it are leftovers of a longer version, about to be deleted. */
const Rows = Schema.Struct({ length: Schema.Number, revision: Schema.Number });

export const ChatAbout = Schema.Literal("installments");

// `threadId` is made up by the phone, so it only names a chat together with its owner.
export default Table.make(() =>
    Schema.Struct({
        /** What a chat without a title is about. The app words it in the person's language. */
        about: Schema.optional(ChatAbout),
        activity: Rows,
        /** The person's last message, so another phone can tell it has not read it. */
        asked: Schema.optional(Schema.String),
        /**
         * The guest it came from, until the person goes on in it from the account. Keeping only the account's ledger
         * erases the chats still marked.
         */
        fromGuest: Schema.optional(Schema.String),
        /** When a guest last sent a message in it. Missing in an account's chat, which never expires. */
        guestActiveAt: Schema.optional(Schema.Number),
        /** 0 until its first message is stored. The message is accepted before that, and a run needs its chat. */
        lastActiveAt: Schema.Number,
        message: Rows,
        /** The profile it was started in, whose ledger its changes are for. Null for the personal one. */
        profileId: Schema.NullOr(Schema.String),
        /** How many of its changes are saved and not undone. */
        saved: Schema.Number,
        threadId: Schema.String,
        title: Schema.optional(Schema.String),
        userId: Schema.String,
        /** How many of its changes have no outcome yet. */
        waiting: Schema.Number,
    })
)
    .index("by_guestActiveAt", ["guestActiveAt"])
    .index("by_userId", ["userId"])
    .index("by_userId_and_fromGuest", ["userId", "fromGuest"])
    .index("by_userId_and_lastActiveAt", ["userId", "lastActiveAt"])
    .index("by_userId_and_profileId_and_lastActiveAt", ["userId", "profileId", "lastActiveAt"])
    .index("by_userId_and_threadId", ["userId", "threadId"]);
