import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

export const PublicDeletionPhase = Schema.Literals([
    "prepared",
    "providersRevoked",
    "purged",
    "billingErased",
    "authDeleting",
    "complete",
]);

export default Table.make(() =>
    Schema.Struct({
        // Only one run at a time calls Stripe, RevenueCat and PostHog; a crashed run's claim lapses on its own.
        billingClaimedUntil: Schema.optional(Schema.Number),
        errorCode: Schema.NullOr(Schema.String),
        expiresAt: Schema.Number,
        // Set while the abandoned-job finisher runs; a run that dies at the action time limit leaves it behind.
        finishStartedAt: Schema.optional(Schema.Number),
        lastFinishAt: Schema.optional(Schema.Number),
        googleReceiptChallengeHash: Schema.NullOr(Schema.String),
        googleReceiptDigest: Schema.NullOr(Schema.String),
        phase: Schema.Literals([...PublicDeletionPhase.literals, "purging"]),
        provider: Schema.Union([
            Schema.Literal("appleServerRevoked"),
            Schema.Literal("credentialOnly"),
            Schema.Literal("googleLocalReceipt"),
            Schema.Null,
        ]),
        secretHash: Schema.String,
        stuckAlertedAt: Schema.optional(Schema.Number),
        tokenIdentifier: Schema.optional(Schema.String),
        userId: Schema.NullOr(Schema.String),
    })
)
    .index("by_secretHash", ["secretHash"])
    .index("by_phase_and_expiresAt", ["phase", "expiresAt"])
    .index("by_phase_provider_and_expiresAt", ["phase", "provider", "expiresAt"])
    .index("by_phase_provider_and_lastFinishAt", ["phase", "provider", "lastFinishAt"])
    .index("by_userId", ["userId"]);
