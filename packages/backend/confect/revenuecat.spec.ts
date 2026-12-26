import { Cursor, FunctionSpec, GroupSpec } from "@confect/core";
import * as Schema from "effect/Schema";

import { EntitlementHook } from "./mail.spec";
import { PlanProperties, SubscriptionCapture, SubscriptionWebhook } from "./proAnalytics";

const ReportPage = Schema.Struct({
    continueCursor: Cursor.Cursor,
    isDone: Schema.Boolean,
    userIds: Schema.Array(Schema.String),
});

export default GroupSpec.make()
    .addFunction(
        FunctionSpec.internalMutation({
            name: "mirrorSubscriber",
            args: () => ({ appUserId: Schema.String, subscriber: Schema.String }),
            returns: () => Schema.Boolean,
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            name: "mirroredEntitlement",
            args: () => ({ appUserId: Schema.String }),
            returns: () => Schema.Boolean,
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            name: "sessionUserId",
            args: () => ({}),
            returns: () => Schema.NullOr(Schema.String),
        })
    )
    .addFunction(
        FunctionSpec.publicAction({
            name: "syncFromStore",
            args: () => ({}),
            returns: () => Schema.Boolean,
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            name: "planReport",
            args: () => ({ appUserId: Schema.String }),
            returns: () => Schema.NullOr(PlanProperties),
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "preparePlanReport",
            args: () => ({ appUserId: Schema.String }),
            returns: () => Schema.NullOr(PlanProperties),
        })
    )
    .addFunction(
        FunctionSpec.internalAction({
            name: "reportPlan",
            args: () => ({ appUserId: Schema.String }),
            returns: () => Schema.Boolean,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "entitlementActivated",
            args: () => EntitlementHook,
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "entitlementDeactivated",
            args: () => EntitlementHook,
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalAction({
            name: "reconcileFromStore",
            args: () => ({ appUserId: Schema.String }),
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            name: "planReportUsers",
            args: () => ({ cursor: Schema.NullOr(Cursor.Cursor) }),
            returns: () => ReportPage,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "backfillPlans",
            args: () => ({ cursor: Schema.optional(Cursor.Cursor) }),
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            name: "subscriptionReport",
            args: () => ({ webhook: SubscriptionWebhook }),
            returns: () => Schema.NullOr(SubscriptionCapture),
        })
    )
    .addFunction(
        FunctionSpec.internalAction({
            name: "reportSubscriptionEvent",
            args: () => ({ webhook: SubscriptionWebhook }),
            returns: () => Schema.Boolean,
        })
    );
