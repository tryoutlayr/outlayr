import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

const Leg = Schema.Struct({ amount: Schema.Number, currency: Schema.String });

// One handled bank email: enough to file it once and to recognise the other half of a move. It never holds the
// email's text, subject, counterparty, phone or identity number; the ledger row carries what the user sees.
export default Table.make(() =>
    Schema.Struct({
        // The user's own side, once the ledger account behind it was known.
        accountId: Schema.NullOr(Schema.String),
        // Present while the review screen still has to ask whether this was a move between the user's accounts.
        askedAt: Schema.optional(Schema.Number),
        // The institution that sent the email, for a question about an account the ledger does not hold.
        bank: Schema.String,
        date: Schema.Number,
        fee: Schema.Number,
        key: Schema.String,
        kind: Schema.Literals(["out", "in", "exchange", "reversal"]),
        // The other half's ledger row: tombstoned already when it landed for an exchange whose cost is unknown.
        legId: Schema.optional(Schema.String),
        localId: Schema.NullOr(Schema.String),
        // The bank's own clock, which stays equal when the same email is forwarded a second time.
        localTime: Schema.NullOr(Schema.String),
        money: Schema.NullOr(Leg),
        origin: Schema.Literals(["filed", "linked"]),
        // The account the email names on the other side, and whether it names one the ledger does not hold.
        otherId: Schema.NullOr(Schema.String),
        elsewhere: Schema.Boolean,
        // The counterparty is probably a person, so the entry's name stays out of web lookups and shared knowledge.
        person: Schema.Boolean,
        received: Schema.NullOr(Leg),
        reference: Schema.NullOr(Schema.String),
        // The row's or transfer's updatedAt after our last write; another value means the user changed it since.
        stamp: Schema.optional(Schema.Number),
        toSelf: Schema.NullOr(Schema.Boolean),
        transferId: Schema.optional(Schema.String),
        trust: Schema.Literals(["verified", "unverified"]),
        userId: Schema.String,
    })
)
    .index("by_userId", ["userId", "key"])
    .index("by_userId_and_askedAt", ["userId", "askedAt"])
    .index("by_userId_and_date", ["userId", "date"])
    .index("by_userId_and_localId", ["userId", "localId"])
    .index("by_userId_and_reference", ["userId", "reference"])
    .index("by_userId_and_transferId", ["userId", "transferId"]);
