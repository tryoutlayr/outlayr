import { EntryKind } from "@outlayr/money/ledger-view";
import * as Schema from "effect/Schema";

import { LoggedEntry, RepeatInput } from "./mcpEntries";

const { every: RepeatEvery, interval: Interval } = RepeatInput.fields;
const State = Schema.Literals(["active", "paused", "finished"]);
const Target = { expectedVersion: Schema.Number, scheduleId: Schema.String };
const SkipDue = { skipDue: Schema.optional(Schema.Boolean) };

export const ScheduleView = Schema.Struct({
    account: Schema.NullOr(Schema.String),
    accountId: Schema.NullOr(Schema.String),
    amount: Schema.Number,
    category: Schema.NullOr(Schema.String),
    categoryId: Schema.NullOr(Schema.String),
    currency: Schema.String,
    dayOfMonth: Schema.NullOr(Schema.Number),
    due: Schema.mutable(Schema.Array(Schema.String)),
    every: RepeatEvery,
    id: Schema.String,
    interval: Schema.Number,
    kind: EntryKind,
    nextCharge: Schema.NullOr(Schema.String),
    note: Schema.String,
    pausedSince: Schema.NullOr(Schema.String),
    state: State,
    until: Schema.NullOr(Schema.String),
    version: Schema.Number,
});

export const Schedules = Schema.Struct({ schedules: Schema.mutable(Schema.Array(ScheduleView)) });

export const ListSchedulesInput = { state: Schema.optional(State) };

export const UpdateScheduleInput = {
    ...Target,
    ...SkipDue,
    patch: Schema.Struct({
        amount: Schema.optional(Schema.Number),
        dayOfMonth: Schema.optional(Schema.Int.check(Schema.isBetween({ maximum: 31, minimum: 1 }))),
        every: Schema.optional(RepeatEvery),
        interval: Interval,
        nextDate: Schema.optional(Schema.String),
        until: Schema.optional(Schema.NullOr(Schema.String)),
    }),
};

export const CorrectPostedChargeInput = {
    amount: Schema.optional(Schema.Number),
    date: Schema.optional(Schema.String),
    entryId: Schema.String,
    expectedVersion: Schema.Number,
    timestamp: Schema.optional(Schema.String),
};

export const CorrectedCharge = Schema.Struct({ entry: LoggedEntry, schedule: Schema.NullOr(ScheduleView) });

export const PauseScheduleInput = { ...Target, ...SkipDue, resumeOn: Schema.optional(Schema.String) };
export const ResumeScheduleInput = Target;
export const StopScheduleInput = { ...Target, ...SkipDue };
