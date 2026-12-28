import * as Schema from "effect/Schema";

export const EmailMoney = Schema.Struct({ amount: Schema.Finite, currency: Schema.String });

export const EmailAccount = Schema.Struct({
    bank: Schema.NullOr(Schema.String),
    digits: Schema.NullOr(Schema.String),
});

export const EmailRead = Schema.Struct({
    channel: Schema.Literals(["card", "mobilePayment", "bankTransfer", "other"]),
    concept: Schema.NullOr(Schema.String),
    counterparty: Schema.NullOr(Schema.String),
    fee: Schema.NullOr(Schema.Finite),
    from: Schema.NullOr(EmailAccount),
    kind: Schema.Literals(["out", "in", "exchange", "declined", "reversal", "other"]),
    localTime: Schema.NullOr(Schema.String),
    money: Schema.NullOr(EmailMoney),
    received: Schema.NullOr(EmailMoney),
    reference: Schema.NullOr(Schema.String),
    to: Schema.NullOr(EmailAccount),
    toSelf: Schema.NullOr(Schema.Boolean),
});

export type EmailRead = typeof EmailRead.Type;
