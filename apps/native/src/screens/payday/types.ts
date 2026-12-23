import * as Schema from "effect/Schema";

import type { PayRhythm } from "@/domain/payday";

export type PaydayRhythmParam = PayRhythm | "varies";

const dayOfMonth = Schema.Int.check(Schema.isBetween({ maximum: 31, minimum: 1 }));
const weekday = Schema.Int.check(Schema.isBetween({ maximum: 6, minimum: 0 }));

const payPattern = Schema.Union([
    Schema.Struct({ day: dayOfMonth, kind: Schema.Literal("monthly") }),
    Schema.Struct({ days: Schema.Tuple([dayOfMonth, dayOfMonth]), kind: Schema.Literal("twice") }),
    Schema.Struct({ kind: Schema.Literal("weekly"), weekday }),
    Schema.Struct({ kind: Schema.Literal("fortnightly"), weekday }),
]);

export const PaydayPrefill = Schema.Struct({
    accountId: Schema.NullOr(Schema.String),
    amount: Schema.Finite.check(Schema.isGreaterThan(0)),
    categoryId: Schema.NullOr(Schema.String),
    currency: Schema.String,
    name: Schema.String,
    next: Schema.Finite,
    pattern: payPattern,
});

export type PaydayPrefill = typeof PaydayPrefill.Type;

const PaydayPrefillJson = Schema.fromJsonString(PaydayPrefill);

export const decodePaydayPrefill = Schema.decodeUnknownOption(PaydayPrefillJson);
export const encodePaydayPrefill = Schema.encodeSync(PaydayPrefillJson);
