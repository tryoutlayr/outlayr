import { Table } from "@confect/core";
import { LANGUAGES } from "@outlayr/email/language";
import * as Schema from "effect/Schema";

import { Id } from "../_generated/id";

export const OutboundEmail = Schema.Struct({
    expiresAt: Schema.optional(Schema.Number),
    html: Schema.optional(Schema.String),
    replyTo: Schema.optional(Schema.String),
    subject: Schema.String,
    text: Schema.String,
    to: Schema.String,
});

export default Table.make(() =>
    Schema.Struct({
        ...OutboundEmail.fields,
        expiry: Schema.optional(Id("_scheduled_functions")),
        // Old workpool jobs may still reference these rows. Delivery skips them.
        notice: Schema.optional(
            Schema.Struct({
                keys: Schema.Array(Schema.String),
                language: Schema.Literals(LANGUAGES),
                userId: Schema.String,
            })
        ),
    })
);
