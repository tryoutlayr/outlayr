import * as Schema from "effect/Schema";

export const OpeningCell = Schema.Struct({
    accountId: Schema.String,
    amount: Schema.Number,
    amountUsd: Schema.Number,
    count: Schema.Number,
    currencyCode: Schema.NullOr(Schema.String),
    dateKey: Schema.String,
    income: Schema.Boolean,
    unconvertedAmount: Schema.Number,
    unconvertedCount: Schema.Number,
});

export const HomeHistory = Schema.Struct({
    since: Schema.Number,
    until: Schema.Number,
    currency: Schema.String,
    flows: Schema.Array(
        Schema.Struct({
            accountId: Schema.NullOr(Schema.String),
            first: Schema.Number,
            last: Schema.Number,
            income: Schema.Number,
            spent: Schema.Number,
        })
    ),
});
