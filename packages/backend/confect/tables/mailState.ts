import { Table } from "@confect/core";
import { LANGUAGES } from "@outlayr/email/language";
import * as Schema from "effect/Schema";

export const NewsChoice = Schema.Literals(["yes", "no"]);
export const NewsSource = Schema.Literals(["signup", "ask", "settings"]);

export default Table.make(() =>
    Schema.Struct({
        language: Schema.Literals(LANGUAGES),
        newAccount: Schema.optional(Schema.Boolean),
        productNews: Schema.optional(
            Schema.Struct({
                choice: NewsChoice,
                at: Schema.Number,
                source: Schema.Union([NewsSource, Schema.Literals(["enrolled", "unsubscribe"])]),
                countryCode: Schema.NullOr(Schema.String),
            })
        ),
        // The address PostHog may hold. Cleared only once its removal is confirmed.
        newsEmail: Schema.optional(Schema.String),
        // Emails sent before an address change still carry the old address in their unsubscribe link.
        newsOldEmail: Schema.optional(Schema.String),
        newsPlan: Schema.optional(Schema.Literals(["pro", "free"])),
        // When a sync is owed. It stays set until PostHog confirms, and a cron runs whatever is overdue.
        newsDueAt: Schema.optional(Schema.Number),
        newsFailingSince: Schema.optional(Schema.Number),
        newsLeaseUntil: Schema.optional(Schema.Number),
        // A timed-out write can still land after the one that replaced it, so each change is sent twice.
        newsStage: Schema.optional(Schema.Literals(["send", "confirm", "settled"])),
        newsRevision: Schema.optional(Schema.Number),
        // Older rows retain the keys of policy emails already sent.
        notices: Schema.optional(Schema.Array(Schema.String)),
        proSentAt: Schema.NullOr(Schema.Number),
        userId: Schema.String,
        welcomedAt: Schema.NullOr(Schema.Number),
    })
)
    .index("by_userId", ["userId"])
    .index("by_newsEmail", ["newsEmail"])
    .index("by_newsOldEmail", ["newsOldEmail"])
    .index("by_newsDueAt", ["newsDueAt"]);
