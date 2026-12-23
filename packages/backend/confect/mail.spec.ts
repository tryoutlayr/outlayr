import { FunctionSpec, GroupSpec } from "@confect/core";
import { LANGUAGES } from "@outlayr/email/language";
import * as Schema from "effect/Schema";

import { NewsChoice, NewsSource } from "./tables/mailState";

const Language = Schema.Literals(LANGUAGES);

const UserLanguage = () => ({ language: Language, userId: Schema.String });

const Store = Schema.Literals([
    "AMAZON",
    "APP_STORE",
    "MAC_APP_STORE",
    "GALAXY",
    "PADDLE",
    "PLAY_STORE",
    "PROMOTIONAL",
    "RC_BILLING",
    "ROKU",
    "STRIPE",
    "TEST_STORE",
    "EXTERNAL",
    "UNKNOWN_STORE",
]);

export const Entitlement = {
    expiresAtMs: Schema.optional(Schema.Number),
    productId: Schema.optional(Schema.String),
    store: Schema.optional(Store),
};

export const EntitlementHook = {
    ...Entitlement,
    appUserId: Schema.String,
    entitlementId: Schema.String,
    isSandbox: Schema.Boolean,
    ownershipType: Schema.optional(Schema.Literals(["PURCHASED", "FAMILY_SHARED", "UNKNOWN"])),
    purchasedAtMs: Schema.optional(Schema.Number),
    sourceEventType: Schema.String,
};

const Recipient = Schema.Struct({ email: Schema.String, language: Language, userId: Schema.String });

const User = () => ({ userId: Schema.String });
const Plan = Schema.Literals(["free", "pro"]);

export default GroupSpec.make()
    .addFunction(
        FunctionSpec.publicQuery({
            name: "productNews",
            args: () => ({}),
            returns: () =>
                Schema.Struct({
                    available: Schema.Boolean,
                    choice: Schema.Literals(["yes", "no", "unanswered"]),
                    email: Schema.NullOr(Schema.String),
                    prompt: Schema.Union([Schema.Literal("signup"), Schema.Literal("ask"), Schema.Null]),
                }),
        })
    )
    .addFunction(
        FunctionSpec.publicMutation({
            name: "setProductNews",
            args: () => ({
                choice: NewsChoice,
                source: NewsSource,
                countryCode: Schema.NullOr(Schema.String.check(Schema.isPattern(/^[A-Za-z]{2}$/))),
            }),
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "enrollNews",
            args: () => ({
                people: Schema.Array(
                    Schema.Struct({ countryCode: Schema.String, language: Language, userId: Schema.String })
                ),
            }),
            returns: () => Schema.Struct({ enrolled: Schema.Number, skipped: Schema.Number }),
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "unsubscribe",
            args: () => ({ entries: Schema.Array(Schema.Struct({ email: Schema.String, at: Schema.Number })) }),
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "emailChanged",
            args: User,
            returns: () => Schema.Null,
        })
    )
    .addFunction(FunctionSpec.internalMutation({ name: "resumeNews", args: () => ({}), returns: () => Schema.Number }))
    .addFunction(
        FunctionSpec.internalMutation({
            name: "startNews",
            args: User,
            returns: () =>
                Schema.NullOr(
                    Schema.Struct({
                        choiceAt: Schema.Number,
                        contact: Schema.NullOr(Schema.Struct({ email: Schema.String, language: Language, plan: Plan })),
                        earlier: Schema.Array(Schema.String),
                        lease: Schema.Number,
                        revision: Schema.Number,
                        sentBefore: Schema.Boolean,
                    })
                ),
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "claimNewsEmail",
            args: () => ({
                ...User(),
                revision: Schema.Number,
                email: Schema.String,
                optedOutAt: Schema.NullOr(Schema.Number),
            }),
            returns: () => Schema.Boolean,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "newsUnsubscribed",
            args: () => ({ ...User(), at: Schema.Number }),
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "finishNews",
            args: () => ({
                ...User(),
                revision: Schema.Number,
                lease: Schema.Number,
                done: Schema.Boolean,
            }),
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalAction({
            name: "reconcileNews",
            args: () => ({}),
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalAction({
            name: "syncNews",
            args: User,
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({ name: "claimWelcome", args: UserLanguage, returns: () => Schema.Null })
    )
    .addFunction(
        FunctionSpec.internalMutation({ name: "rememberLanguage", args: UserLanguage, returns: () => Schema.Null })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            name: "welcomeRecipient",
            args: () => ({ userId: Schema.String }),
            returns: () =>
                Schema.NullOr(
                    Schema.Struct({
                        email: Schema.String,
                        language: Language,
                        provider: Schema.Literals(["apple", "email", "google"]),
                    })
                ),
        })
    )

    .addFunction(
        FunctionSpec.internalMutation({
            name: "claimPro",
            args: () => EntitlementHook,
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            name: "recipient",
            args: () => ({ userId: Schema.String }),
            returns: () => Schema.NullOr(Recipient),
        })
    );
