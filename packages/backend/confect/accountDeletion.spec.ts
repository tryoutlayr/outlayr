import { FunctionSpec, GroupSpec } from "@confect/core";
import * as Schema from "effect/Schema";

import { Id } from "./_generated/id";
import accountDeletionJobs from "./_generated/tables/accountDeletionJobs";
import type { onCreate } from "./lib/betterAuth";
import { PublicDeletionPhase } from "./tables/accountDeletionJobs";

const DeletionStatus = Schema.Struct({
    errorCode: accountDeletionJobs.Fields.fields.errorCode,
    phase: PublicDeletionPhase,
});

const ResumeArgs = () => ({ resumeSecret: Schema.String });
const JobArgs = () => ({ jobId: Id("accountDeletionJobs") });
const ClaimArgs = () => ({ claimedUntil: Schema.Number, jobId: Id("accountDeletionJobs") });
const UserArgs = () => ({ userId: Schema.String });

export default GroupSpec.make()
    .addFunction(FunctionSpec.convexInternalMutation<typeof onCreate>()("onCreate"))
    // Callers use `accountStatus`. `isLive` and `isDeleting` stay for one deploy, for actions already running.
    .addFunction(FunctionSpec.internalQuery({ name: "isLive", args: UserArgs, returns: () => Schema.Boolean }))
    .addFunction(FunctionSpec.internalQuery({ name: "billingPassed", args: UserArgs, returns: () => Schema.Boolean }))
    .addFunction(
        FunctionSpec.internalAction({
            name: "eraseLateWrites",
            args: () => ({ userId: Schema.String, attempt: Schema.Number }),
            returns: () => Schema.Null,
        })
    )
    .addFunction(FunctionSpec.internalQuery({ name: "isDeleting", args: UserArgs, returns: () => Schema.Boolean }))
    .addFunction(
        FunctionSpec.publicMutation({
            name: "prepare",
            args: () => ({}),
            returns: () =>
                Schema.Struct({
                    phase: PublicDeletionPhase,
                    receiptChallenge: Schema.String,
                    resumeSecret: Schema.String,
                }),
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "prepareForGuest",
            args: UserArgs,
            returns: () =>
                Schema.NullOr(
                    Schema.Struct({ phase: accountDeletionJobs.Fields.fields.phase, resumeSecret: Schema.String })
                ),
        })
    )
    .addFunction(
        FunctionSpec.internalAction({
            name: "startForGuest",
            args: UserArgs,
            returns: () => Schema.Struct({ deleted: Schema.Boolean }),
        })
    )
    .addFunction(
        FunctionSpec.publicMutation({
            name: "submitGoogleLocalReceipt",
            args: () => ({ receiptChallenge: Schema.String, resumeSecret: Schema.String }),
            returns: () => DeletionStatus,
        })
    )
    .addFunction(
        FunctionSpec.publicMutation({ name: "recordAppleRevocation", args: ResumeArgs, returns: () => DeletionStatus })
    )
    .addFunction(
        FunctionSpec.publicMutation({ name: "recordCredentialOnly", args: ResumeArgs, returns: () => DeletionStatus })
    )
    .addFunction(FunctionSpec.publicMutation({ name: "advance", args: ResumeArgs, returns: () => DeletionStatus }))
    .addFunction(
        FunctionSpec.internalMutation({
            name: "advanceById",
            args: JobArgs,
            returns: () => Schema.NullOr(DeletionStatus),
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "claimBilling",
            args: () => ({
                target: Schema.Union([Schema.Struct(JobArgs()), Schema.Struct(ResumeArgs())]),
            }),
            returns: () =>
                Schema.Union([
                    Schema.Struct({ kind: Schema.Literal("done"), status: DeletionStatus }),
                    Schema.Struct({ kind: Schema.Literal("busy") }),
                    Schema.Struct({ kind: Schema.Literal("leave") }),
                    Schema.Struct({
                        claimedUntil: Schema.Number,
                        jobId: Id("accountDeletionJobs"),
                        kind: Schema.Literal("erase"),
                        userId: Schema.String,
                    }),
                ]),
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({ name: "releaseBillingClaim", args: ClaimArgs, returns: () => Schema.Null })
    )
    .addFunction(
        FunctionSpec.internalMutation({ name: "recordBillingErased", args: ClaimArgs, returns: () => DeletionStatus })
    )
    .addFunction(FunctionSpec.publicAction({ name: "eraseBilling", args: ResumeArgs, returns: () => DeletionStatus }))
    .addFunction(
        FunctionSpec.publicQuery({
            name: "poll",
            args: () => ({ at: Schema.optional(Schema.Number), resumeSecret: Schema.String }),
            returns: () => Schema.NullOr(DeletionStatus),
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            name: "resumeUserId",
            args: ResumeArgs,
            returns: () => Schema.NullOr(Schema.String),
        })
    )
    .addFunction(
        FunctionSpec.internalAction({
            name: "revokeProviderToken",
            args: () => ({ provider: Schema.Literals(["apple", "google"]), token: Schema.String }),
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({ name: "cleanupExpired", args: () => ({}), returns: () => Schema.Null })
    )
    .addFunction(
        FunctionSpec.internalMutation({ name: "finishAbandoned", args: () => ({}), returns: () => Schema.Null })
    )
    .addFunction(
        FunctionSpec.internalAction({
            name: "finishJob",
            args: JobArgs,
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            name: "phaseOf",
            args: JobArgs,
            returns: () => Schema.NullOr(accountDeletionJobs.Fields.fields.phase),
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "beginFinish",
            args: JobArgs,
            returns: () =>
                Schema.NullOr(
                    Schema.Struct({
                        alerted: Schema.Boolean,
                        interrupted: Schema.Boolean,
                        phase: accountDeletionJobs.Fields.fields.phase,
                        provider: Schema.String,
                    })
                ),
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "settleFinish",
            args: () => ({ alerted: Schema.Boolean, done: Schema.Boolean, jobId: Id("accountDeletionJobs") }),
            returns: () => Schema.Null,
        })
    );
