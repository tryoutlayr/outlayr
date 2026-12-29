import { SchemaToValidator } from "@confect/core";
import { tool } from "@convex-dev/mcp";
import * as Schema from "effect/Schema";

import { internal } from "../convex/_generated/api";
import { statesLedgerDay } from "./lib/mcpLedgerDay";
import {
    CorrectedCharge,
    CorrectPostedChargeInput,
    ListSchedulesInput,
    PauseScheduleInput,
    ResumeScheduleInput,
    Schedules,
    ScheduleView,
    StopScheduleInput,
    UpdateScheduleInput,
} from "./mcpSchedules";

const SCHEDULE_TARGET =
    "`scheduleId` and `expectedVersion` come from list_schedules. If the schedule already matches the request, nothing is written, so a retry is safe; otherwise a stale version fails with a message to read it again.";
const SKIP_DUE =
    "Charges due but not posted yet are listed in `due`: opening Outlayr on the phone posts them, and `skipDue: true` drops them.";

export const scheduleTools = (
    scopes: { edit: string; read: string },
    requireScopes: (user: { scopes: string[] }, ...needed: string[]) => void
) => ({
    list_schedules: statesLedgerDay(
        tool({
            annotations: { readOnlyHint: true },
            args: SchemaToValidator.compileSchema(Schema.Struct(ListSchedulesInput)).fields,
            description: [
                "Every repeating entry's schedule: active, paused and finished, next charge first. A finished schedule is listed only while its last entry still holds the schedule.",
                "`id` and `version` identify it for update_schedule, pause_schedule, resume_schedule and stop_schedule. The id moves on when a charge posts; an older id still works while Outlayr can trace it.",
                "`every` and `interval` say how often it charges, `dayOfMonth` which day it aims for in shorter months, and `until` its last possible day.",
                "`nextCharge` is the next one, or for a paused schedule the one it resumes on. `due` lists charges whose day came but that no entry covers yet.",
            ].join(" "),
            handler: (ctx, args, user) => ctx.runQuery(internal.mcpSchedules.listSchedules, { ...args, user }),
            returns: SchemaToValidator.compileSchema(Schedules),
            scope: scopes.read,
        })
    ),
    update_schedule: statesLedgerDay(
        tool({
            annotations: { openWorldHint: false },
            args: SchemaToValidator.compileSchema(Schema.Struct(UpdateScheduleInput)).fields,
            description: [
                "Changes a repeating entry's future charges. Entries already posted stay as they are. Requires ledger:read.",
                SCHEDULE_TARGET,
                "Only the `patch` fields you pass change. `nextDate` (YYYY-MM-DD, after today) moves the next charge, and later ones follow its day: moving a monthly payment from the 1st to the 28th needs only the next 28th.",
                "Pass `dayOfMonth` too when the next month is shorter than the day wanted, such as 31 with a nextDate of February 28.",
                "`every` is day, week, month or year and `interval` how many of those between charges (1 to 365). `amount` is positive, in the schedule's currency. `until` is the last YYYY-MM-DD it can charge; null clears it.",
                "A finished schedule starts again with a `nextDate`. A paused one keeps its next charge until it is resumed.",
                SKIP_DUE,
                "Returns the schedule as saved; use its `id` and `version` from then on.",
            ].join(" "),
            handler: (ctx, args, user) => {
                requireScopes(user, scopes.read);
                return ctx.runMutation(internal.mcpSchedules.updateSchedule, { ...args, user });
            },
            returns: SchemaToValidator.compileSchema(ScheduleView),
            scope: scopes.edit,
        })
    ),
    correct_posted_charge: statesLedgerDay(
        tool({
            annotations: { openWorldHint: false },
            args: SchemaToValidator.compileSchema(Schema.Struct(CorrectPostedChargeInput)).fields,
            description: [
                "Corrects one charge a repeating entry already posted: the amount it really was, or when it really cleared. The schedule keeps its planned day and amount, so a check planned for the 28th that cleared on the 1st leaves every later one on the 28th. Requires ledger:read.",
                "`entryId` and `expectedVersion` come from recent_transactions or search_transactions. If the entry already matches the request, nothing is written, so a retry is safe; otherwise a stale version fails with a message to read it again.",
                "`amount` is positive, in the entry's currency. `date` is YYYY-MM-DD in the ledger's time zone, today or earlier; repeating the same day keeps the original time.",
                "For an exact time, pass `timestamp` in ISO 8601 with Z or an offset. If supplied, `date` must match the timestamp's ledger day.",
                "Only the fields you pass change, and the USD value and exchange rate are frozen again at the corrected date. To change the charges to come, use update_schedule.",
                "Refused while a later charge is due but not posted: opening Outlayr on the phone posts it. An entry that never repeated belongs to update_entry, and a purchase paid in installments to update_installment_plan. One that is split or has a card fee is corrected in the Outlayr app.",
                "Returns the `entry` as saved and the `schedule` it belongs to, with the schedule's current `id` and `version`; null when Outlayr can't trace one. The entry no longer carries the schedule after a correction, so update_entry and delete_entry work on it.",
            ].join(" "),
            handler: (ctx, args, user) => {
                requireScopes(user, scopes.read);
                return ctx.runMutation(internal.mcpSchedules.correctPostedCharge, { ...args, user });
            },
            returns: SchemaToValidator.compileSchema(CorrectedCharge),
            scope: scopes.edit,
        })
    ),
    pause_schedule: statesLedgerDay(
        tool({
            annotations: { openWorldHint: false },
            args: SchemaToValidator.compileSchema(Schema.Struct(PauseScheduleInput)).fields,
            description: [
                "Pauses a repeating entry so it stops charging. Entries already posted stay. Requires ledger:read.",
                SCHEDULE_TARGET,
                "`resumeOn` (YYYY-MM-DD, after today) skips every charge before that day and resumes on the first one from it; without it the pause lasts until resume_schedule.",
                SKIP_DUE,
            ].join(" "),
            handler: (ctx, args, user) => {
                requireScopes(user, scopes.read);
                return ctx.runMutation(internal.mcpSchedules.pauseSchedule, { ...args, user });
            },
            returns: SchemaToValidator.compileSchema(ScheduleView),
            scope: scopes.edit,
        })
    ),
    resume_schedule: statesLedgerDay(
        tool({
            annotations: { openWorldHint: false },
            args: SchemaToValidator.compileSchema(Schema.Struct(ResumeScheduleInput)).fields,
            description: [
                "Resumes a paused repeating entry at its first regular charge after today. Charges that fell during the pause are not posted. Requires ledger:read.",
                SCHEDULE_TARGET,
            ].join(" "),
            handler: (ctx, args, user) => {
                requireScopes(user, scopes.read);
                return ctx.runMutation(internal.mcpSchedules.resumeSchedule, { ...args, user });
            },
            returns: SchemaToValidator.compileSchema(ScheduleView),
            scope: scopes.edit,
        })
    ),
    stop_schedule: statesLedgerDay(
        tool({
            annotations: { destructiveHint: true, openWorldHint: false },
            args: SchemaToValidator.compileSchema(Schema.Struct(StopScheduleInput)).fields,
            description: [
                "Ends a repeating entry for good, as Stop does in the app. Entries already posted stay. Requires ledger:read. Ask the user to confirm first.",
                SCHEDULE_TARGET,
                "A charge already in the ledger with a future date still comes: then the schedule stays active with `until` on that day. To drop that charge too, pause the schedule without `resumeOn`, then stop it.",
                SKIP_DUE,
                "Tell the user to open Outlayr on their phone before the next charge would have come, so it learns about the change.",
            ].join(" "),
            handler: (ctx, args, user) => {
                requireScopes(user, scopes.read);
                return ctx.runMutation(internal.mcpSchedules.stopSchedule, { ...args, user });
            },
            returns: SchemaToValidator.compileSchema(ScheduleView),
            scope: scopes.edit,
        })
    ),
});
