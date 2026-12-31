import { Table } from "@confect/core";
import { AccountLabel } from "@outlayr/banking/mercadopago/api";
import { PaymentCursor } from "@outlayr/banking/mercadopago/cursor";
import * as Schema from "effect/Schema";

import { Id } from "../_generated/id";

export const LinkStatus = Schema.Literals(["importing", "active", "reconnect"]);

// One per person. The bank row it owns is what entries are filed through, and both always go together.
export default Table.make(() =>
    Schema.Struct({
        // What the person recognizes the account by.
        account: Schema.NullOr(AccountLabel),
        bankAccountId: Id("bankAccounts"),
        // When the next sync may start; absent while only a new sign-in can help.
        dueAt: Schema.optional(Schema.Number),
        expiresAt: Schema.Number,
        // Syncs that failed in a row, which spaces the next ones out.
        failures: Schema.Number,
        // Both tokens, sealed: they can move money, so they are never returned or logged. Absent once refused.
        grant: Schema.optional(Schema.String),
        imported: Schema.Number,
        // The Mercado Pago user, for the searches and to tell a reconnection from another account.
        ownerId: Schema.String,
        paid: PaymentCursor,
        received: PaymentCursor,
        status: LinkStatus,
        syncedAt: Schema.optional(Schema.Number),
        userId: Schema.String,
    })
)
    .index("by_userId", ["userId"])
    .index("by_dueAt", ["dueAt"]);
