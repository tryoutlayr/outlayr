import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

export const ForwardingRequest = Schema.Struct({
    code: Schema.NullOr(Schema.String),
    link: Schema.NullOr(Schema.String),
    requestedBy: Schema.NullOr(Schema.String),
});

export type ForwardingRequest = typeof ForwardingRequest.Type;

export default Table.make(() =>
    Schema.Struct({
        /** The consent version accepted when turned on: emails are read later, with no app to ask. */
        aiConsent: Schema.Number,
        /** The part of the address that makes it this user's. The domain is in config. */
        code: Schema.String,
        createdAt: Schema.Number,
        firstEmailAt: Schema.optional(Schema.Number),
        /** Google's confirmation for the owner's eyes only. It is deleted at `expiresAt`. */
        forwarding: Schema.optional(Schema.Struct({ ...ForwardingRequest.fields, expiresAt: Schema.Number })),
        forwardingAt: Schema.optional(Schema.Number),
        overLimitAt: Schema.optional(Schema.Number),
        pausedAt: Schema.optional(Schema.Number),
        /** Why there is no address yet: the provider is at its limit, or did not answer in time. */
        problem: Schema.optional(Schema.Literals(["full", "late"])),
        /** When the provider began to take mail for it. Until then the address is shown to nobody. */
        readyAt: Schema.optional(Schema.Number),
        userId: Schema.String,
    })
)
    .index("by_code", ["code"])
    .index("by_userId", ["userId"]);
