import { Table } from "@confect/core";
import { BankAccountKind, BankAccountStatus, BankBalance, BankFeedName } from "@outlayr/banking/provider";
import * as Schema from "effect/Schema";

// The account localId in Personal that new bank entries attach to; null until a link matches or creates one.
export default Table.make(() =>
    Schema.Struct({
        accountId: Schema.String,
        // Set once the opening balance came from the bank, so later user edits are never overwritten.
        anchoredAt: Schema.optional(Schema.Number),
        balance: Schema.optional(Schema.NullOr(BankBalance)),
        // Last time we asked the provider for a refresh, which caps the paid call at one a day.
        balanceRequestedAt: Schema.optional(Schema.Number),
        balances: Schema.optional(Schema.Boolean),
        // Accounts from one bank sign-in share it; absent on rows linked before the provider had one.
        connection: Schema.optional(Schema.String),
        cursor: Schema.optional(Schema.String),
        filesInto: Schema.optional(Schema.NullOr(Schema.String)),
        // Set while a new link brings in its first history for a ledger account that was already there, where an
        // unlinked bank may have left entries; cleared once that history is whole.
        firstHistoryAt: Schema.optional(Schema.Number),
        // The highest sync seq a pull wrote into the ledger for this bank account, so a client can wait for it.
        filedSeq: Schema.optional(Schema.Number),
        // Provider credential for the connection (Plaid's access token), sealed at rest: never returned or logged.
        grant: Schema.optional(Schema.String),
        // From the provider's sync: false while a backfill is still arriving, so the opening balance waits for it.
        historyComplete: Schema.optional(Schema.Boolean),
        institution: Schema.String,
        kind: BankAccountKind,
        // Set once the plan with bank sync ended: the records go 12 months later. Null stops that clock while the plan
        // is back but the bank is not linked again.
        lapsedAt: Schema.optional(Schema.NullOr(Schema.Number)),
        last4: Schema.NullOr(Schema.String),
        linkedAt: Schema.Number,
        // Counts the new links this row took, so a late answer about an earlier one can be told apart.
        linkSeq: Schema.optional(Schema.Number),
        name: Schema.String,
        // The account id the row was first linked under, once a new link replaced it: the ledger account's id
        // derives from it.
        openedAs: Schema.optional(Schema.String),
        persistentId: Schema.optional(Schema.String),
        provider: BankFeedName,
        // The lease serializes pulls per account; `pullAgain` asks for one more run instead of interleaving two.
        pullAgain: Schema.optional(Schema.Boolean),
        pullLease: Schema.optional(Schema.Struct({ token: Schema.String, until: Schema.Number })),
        pulledAt: Schema.optional(Schema.Number),
        // Set while a new link replays the history an ended one already filed; cleared once that history is whole.
        relinkedAt: Schema.optional(Schema.Number),
        // On a lapsed account: the provider has yet to confirm the end of its connection, so the key stays.
        releasing: Schema.optional(Schema.Boolean),
        status: BankAccountStatus,
        // When the provider last refreshed the history a pull listed, which may trail the balance snapshot.
        transactionsAsOf: Schema.optional(Schema.Number),
        userId: Schema.String,
    })
)
    .index("by_userId", ["userId"])
    .index("by_provider_and_accountId", ["provider", "accountId"])
    .index("by_provider_and_connection", ["provider", "connection"]);
