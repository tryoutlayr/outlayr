import * as Schema from "effect/Schema";

export const CheckoutTrigger = Schema.String.check(Schema.isPattern(/^[a-z0-9_-]{1,40}$/i));

export const CheckoutOptions = Schema.Struct({
    from: Schema.optional(CheckoutTrigger),
    returnTo: Schema.optional(Schema.Literal("pro")),
});
export type CheckoutOptions = typeof CheckoutOptions.Type;
