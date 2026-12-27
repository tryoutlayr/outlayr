import * as Schema from "effect/Schema";

export const MAX_PRIORITIES = 3;

export const OnboardingPicks = Schema.Struct({
    /** Kept with its currency: a figure typed in one says nothing in another. */
    month: Schema.NullOr(Schema.Struct({ amount: Schema.Number, currency: Schema.String })),
    /** Ids of the categories to watch, in the order they were picked. */
    priorities: Schema.Array(Schema.String),
    reminder: Schema.Boolean,
});

export type OnboardingPicks = typeof OnboardingPicks.Type;

export const NO_PICKS: OnboardingPicks = { month: null, priorities: [], reminder: false };

/** A pick past the cap pushes out the oldest, so a tap always does something. */
export function togglePriority(picked: readonly string[], id: string): readonly string[] {
    return picked.includes(id) ? picked.filter((kept) => kept !== id) : [...picked, id].slice(-MAX_PRIORITIES);
}

export const monthIn = ({ month }: OnboardingPicks, currency: string) =>
    month !== null && month.currency === currency ? month.amount : 0;
