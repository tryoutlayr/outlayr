import { FunctionSpec, GroupSpec } from "@confect/core";
import * as Schema from "effect/Schema";

import accountDeletionJobs from "./_generated/tables/accountDeletionJobs";
import type { onCreate } from "./lib/betterAuth";
import { PublicDeletionPhase } from "./tables/accountDeletionJobs";

const DeletionStatus = Schema.Struct({
    errorCode: accountDeletionJobs.Fields.fields.errorCode,
    phase: PublicDeletionPhase,
});

const ResumeArgs = () => ({ resumeSecret: Schema.String });
const UserArgs = () => ({ userId: Schema.String });

export default GroupSpec.make()
    .addFunction(FunctionSpec.convexInternalMutation<typeof onCreate>()("onCreate"))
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
        FunctionSpec.internalQuery({
            name: "billingTarget",
            args: ResumeArgs,
            returns: () => Schema.NullOr(Schema.String),
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({ name: "recordBillingErased", args: ResumeArgs, returns: () => DeletionStatus })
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
    );
