import { Table } from "@confect/core";
import { MovementKind } from "@outlayr/banking/mercadopago/transform";
import { BankTransactionStatus } from "@outlayr/banking/provider";
import * as Schema from "effect/Schema";

import { Id } from "../_generated/id";

// What the server last wrote for one bank transaction. The ledger row is the user's once edited, so each update
// compares the row with this record and leaves a field alone when the user changed it.
export default Table.make(() =>
    Schema.Struct({
        amount: Schema.Number,
        bankAccountId: Id("bankAccounts"),
        // With `income`, what the bank reported, whatever the user made of the row; absent on older records.
        currency: Schema.optional(Schema.String),
        date: Schema.Number,
        // Set when the user says the two entries are not a payment, so the pair is never suggested again.
        dismissedAt: Schema.optional(Schema.Number),
        income: Schema.optional(Schema.Boolean),
        key: Schema.String,
        // Mercado Pago only, for its list of recent entries.
        kind: Schema.optional(MovementKind),
        localId: Schema.String,
        note: Schema.String,
        // The conversion stamp: the transfer's updatedAt when the pair became a transfer, compared before undoing
        // it. `pairedDate` is the ledger date the transfer was created with, so a leg is placed without reading it.
        pairedAt: Schema.optional(Schema.Number),
        pairedDate: Schema.optional(Schema.Number),
        // When the bank posted it, in ms; a charge still pending at a snapshot carries none.
        postedAt: Schema.optional(Schema.Number),
        // A linked record names a row the user logged before the bank reported it, so a void must not delete it.
        origin: Schema.Literals(["filed", "linked"]),
        status: BankTransactionStatus,
        // The bank row's `relinkedAt` when that link filed or claimed this record, so no other charge claims it again.
        relinkedAt: Schema.optional(Schema.Number),
        // Set when the two legs became one transfer, so a later pull neither pairs nor revives the rows.
        transferId: Schema.optional(Schema.String),
        // Sticky once any bank write found the row differed from what the filer left, so a later rewrite cannot
        // make a user-edited row eligible again.
        userEdited: Schema.optional(Schema.Literal(true)),
        userId: Schema.String,
        // The values the bank last wrote to the row, the row's updatedAt at that write, and the fields the bank
        // never reports: comparing the stamp is how a recategorized row stays out of a suggestion.
        written: Schema.Struct({
            amount: Schema.Number,
            categoryId: Schema.optional(Schema.NullOr(Schema.String)),
            date: Schema.Number,
            imageKey: Schema.optional(Schema.NullOr(Schema.String)),
            note: Schema.String,
            updatedAt: Schema.optional(Schema.Number),
        }),
    })
)
    .index("by_userId", ["userId", "key"])
    .index("by_userId_and_localId", ["userId", "localId"])
    .index("by_userId_and_transferId", ["userId", "transferId"])
    .index("by_bankAccountId", ["bankAccountId"])
    .index("by_bankAccountId_and_amount_and_date", ["bankAccountId", "amount", "date"])
    .index("by_bankAccountId_and_date", ["bankAccountId", "date"])
    .index("by_bankAccountId_and_postedAt", ["bankAccountId", "postedAt"])
    .index("by_bankAccountId_and_status", ["bankAccountId", "status"])
    .index("by_bankAccountId_and_transferId", ["bankAccountId", "transferId"]);
