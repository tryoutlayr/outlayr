import { FunctionSpec, GroupSpec } from "@confect/core";
import * as Schema from "effect/Schema";

import { Id } from "./_generated/id";
import { EmailRead } from "./lib/emailRead";

export const Trust = Schema.Literals(["verified", "unverified"]);

export const FiledEmail = Schema.Union([
    // `asks` means the review screen has a question about it: see `moveQuestions`.
    Schema.Struct({ asks: Schema.Boolean, entryId: Schema.String, kind: Schema.Literal("filed") }),
    Schema.Struct({
        entryId: Schema.NullOr(Schema.String),
        kind: Schema.Literal("linked"),
        transferId: Schema.NullOr(Schema.String),
    }),
    Schema.Struct({ kind: Schema.Literal("joined"), transferId: Schema.String }),
    // Recorded without a live ledger row, because an amount or an account only the user knows is missing.
    Schema.Struct({ kind: Schema.Literal("held") }),
    Schema.Struct({ kind: Schema.Literal("undone") }),
    Schema.Struct({ kind: Schema.Literal("done") }),
    Schema.Struct({
        kind: Schema.Literal("skipped"),
        reason: Schema.Literals([
            "ambiguous",
            "declined",
            "deleting",
            "edited",
            "noAmount",
            "noLedger",
            "noMatch",
            "notMovement",
            "unverified",
        ]),
    }),
]);

const QuestionSide = Schema.Struct({
    accountId: Schema.NullOr(Schema.String),
    // Null is what the user has to type: the server never estimates it.
    amount: Schema.NullOr(Schema.Number),
    currency: Schema.NullOr(Schema.String),
});

export const MoveQuestion = Schema.Struct({
    // The money already landed in `to`, so only the missing amount or account is left to ask.
    arrived: Schema.Boolean,
    bank: Schema.String,
    date: Schema.Number,
    // Null when nothing is in the ledger yet.
    entryId: Schema.NullOr(Schema.String),
    from: QuestionSide,
    id: Id("emailEntries"),
    // The bank that wrote received the money, so its account is `to`. Otherwise it is `from`.
    incoming: Schema.Boolean,
    to: QuestionSide,
});

export const EmailSource = Schema.Struct({
    bank: Schema.String,
    // An entry filed without a shop looks the same whether it was a card purchase or a transfer.
    card: Schema.Boolean,
    date: Schema.Number,
    entryId: Schema.NullOr(Schema.String),
    fee: Schema.Number,
    id: Id("emailEntries"),
    reference: Schema.NullOr(Schema.String),
    // Shared by the two emails of one move.
    transferId: Schema.NullOr(Schema.String),
    trust: Trust,
});

export const MoveAnswer = Schema.Union([
    // `amount` is the side the email did not say, in that account's currency.
    Schema.Struct({
        amount: Schema.optional(Schema.Number),
        fromAccountId: Schema.String,
        kind: Schema.Literal("move"),
        toAccountId: Schema.String,
    }),
    // A payment to, or money from, someone else. The account and amount are what left, when no entry exists yet.
    Schema.Struct({
        accountId: Schema.optional(Schema.String),
        amount: Schema.optional(Schema.Number),
        kind: Schema.Literal("notMove"),
    }),
]);

export const MoveAnswered = Schema.Struct({
    // "attached": the entry carries a split, tags, photos or a plan a transfer cannot hold.
    kind: Schema.Literals(["attached", "changed", "currency", "done", "needsAccount", "needsAmount"]),
});

export default GroupSpec.make()
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({
                bank: Schema.String,
                messageKey: Schema.String,
                read: EmailRead,
                sentAt: Schema.Number,
                trust: Trust,
                userId: Schema.String,
            }),
            name: "fileEmailRead",
            returns: () => FiledEmail,
        })
    )
    .addFunction(
        FunctionSpec.publicQuery({
            args: () => ({}),
            name: "moveQuestions",
            returns: () => Schema.Array(MoveQuestion),
        })
    )
    .addFunction(
        FunctionSpec.publicQuery({
            args: () => ({}),
            name: "sources",
            returns: () => Schema.Array(EmailSource),
        })
    )
    .addFunction(
        FunctionSpec.publicMutation({
            args: () => ({ answer: MoveAnswer, id: Id("emailEntries") }),
            name: "answerMove",
            returns: () => MoveAnswered,
        })
    );
