import { Table } from "@confect/core";
import { BankingProviderName } from "@outlayr/banking/provider";
import * as Schema from "effect/Schema";

/** What only the provider can end, kept here because its own row goes with the first step. */
export const HeldBank = Schema.Struct({
    accountId: Schema.String,
    connection: Schema.NullOr(Schema.String),
    /** Sealed, as `bankAccounts` stores it. */
    grant: Schema.NullOr(Schema.String),
    provider: BankingProviderName,
});

/**
 * One per person while an "Erase all data" is under way. It goes with its last step, so one that is missing is one
 * that finished. `syncState.erasedAt` holds the moment itself, for as long as the account lives.
 */
export default Table.make(() =>
    Schema.Struct({
        /** Where the current table was left: a `seq`, or a photo's creation time. */
        after: Schema.Number,
        at: Schema.Number,
        attempts: Schema.Number,
        banks: Schema.Array(HeldBank),
        /** When a cron takes over, because the next step should have run by then. */
        dueAt: Schema.Number,
        /** The ledgers not gone through yet. The first is the current one. */
        ledgers: Schema.Array(Schema.String),
        /** Encrypted, as Better Auth stores them. */
        notionTokens: Schema.Array(Schema.String),
        /** A repeat starts over under the next number, and steps of the old one stop. */
        run: Schema.Number,
        stage: Schema.Literals(["access", "ledgers", "account", "photos", "services"]),
        table: Schema.Number,
        userId: Schema.String,
    })
)
    .index("by_userId", ["userId"])
    .index("by_dueAt", ["dueAt"]);
