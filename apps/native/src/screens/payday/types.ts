import * as Schema from "effect/Schema";

import type { PayRhythm } from "@/domain/payday";

export type PaydayRhythmParam = PayRhythm | "varies";

export const PAYDAY_RHYTHMS: readonly PaydayRhythmParam[] = ["monthly", "twice", "weekly", "fortnightly", "varies"];

const dayOfMonth = Schema.Int.check(Schema.isBetween({ maximum: 31, minimum: 1 }));
const weekday = Schema.Int.check(Schema.isBetween({ maximum: 6, minimum: 0 }));

/** The last instant of the year 9999. Far past it, the ledger's zone cannot read a date at all. */
const LAST_INSTANT = 253_402_300_799_999;

// The same day twice would save two identical schedules.
const twoDays = Schema.Tuple([dayOfMonth, dayOfMonth]).check(Schema.makeFilter(([first, second]) => first < second));

const payPattern = Schema.Union([
    Schema.Struct({ day: dayOfMonth, kind: Schema.Literal("monthly") }),
    Schema.Struct({ days: twoDays, kind: Schema.Literal("twice") }),
    Schema.Struct({ kind: Schema.Literal("weekly"), weekday }),
    Schema.Struct({ kind: Schema.Literal("fortnightly"), weekday }),
]);

export const PaydayPrefill = Schema.Struct({
    accountId: Schema.NullOr(Schema.String),
    amount: Schema.Finite.check(Schema.isGreaterThan(0)),
    categoryId: Schema.NullOr(Schema.String),
    currency: Schema.String,
    name: Schema.String,
    next: Schema.Finite.check(Schema.isBetween({ maximum: LAST_INSTANT, minimum: 0 })),
    pattern: payPattern,
});

export type PaydayPrefill = typeof PaydayPrefill.Type;

const PaydayPrefillJson = Schema.fromJsonString(PaydayPrefill);

export const decodePaydayPrefill = Schema.decodeUnknownOption(PaydayPrefillJson);
export const encodePaydayPrefill = Schema.encodeSync(PaydayPrefillJson);
