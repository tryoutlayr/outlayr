import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SchemaGetter from "effect/SchemaGetter";

export const decodeCheckoutFailure = Schema.decodeUnknownOption(
    Schema.Struct({
        code: Schema.Literals(["RATE_LIMITED", "UNAVAILABLE"]),
        retryAfter: Schema.optional(Schema.Number),
    })
);

export const CheckoutTrigger = Schema.String.check(Schema.isPattern(/^[a-z0-9_-]{1,40}$/i));

export const Campaign = Schema.Struct({
    utm_campaign: Schema.optional(Schema.String),
    utm_content: Schema.optional(Schema.String),
    utm_medium: Schema.optional(Schema.String),
    utm_source: Schema.optional(Schema.String),
    utm_term: Schema.optional(Schema.String),
});
export type Campaign = typeof Campaign.Type;

export const CheckoutOptions = Schema.Struct({
    ...Campaign.fields,
    from: Schema.optional(CheckoutTrigger),
    returnTo: Schema.optional(Schema.Literals(["plan", "pro"])),
});
export type CheckoutOptions = typeof CheckoutOptions.Type;

// An ad's URL can carry anything, and the web router reads a numeric ad ID as a number, so a bad tag is dropped.
const CampaignTag = Schema.optional(
    Schema.UndefinedOr(Schema.Union([Schema.String, Schema.Finite])).pipe(
        Schema.decodeTo(Schema.UndefinedOr(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100))), {
            decode: SchemaGetter.transform((value) => (value === undefined ? undefined : String(value).trim())),
            encode: SchemaGetter.transform((value) => value),
        }),
        Schema.catchDecoding(() => Effect.succeed(Option.some(undefined)))
    )
);

/** Decodes campaign tags from a URL or request body without ever failing it. */
export const CampaignTags = Schema.Struct({
    utm_campaign: CampaignTag,
    utm_content: CampaignTag,
    utm_medium: CampaignTag,
    utm_source: CampaignTag,
    utm_term: CampaignTag,
});
