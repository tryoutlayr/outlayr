import { PRO_ENTITLEMENT_ID } from "@outlayr/money/contract";
import * as Clock from "effect/Clock";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { components } from "../convex/_generated/api";
import refs from "./_generated/refs";
import { FunctionImpl, GroupImpl } from "./_generated/server";
import { QueryCtx, Scheduler } from "./_generated/services";
import { recipientOf, verifiedUser } from "./lib/mailRecipient";
import { saveState, stateOf } from "./lib/mailState";
import spec from "./mail.spec";

const ANONYMOUS_PREFIX = "$RCAnonymousID:";

const decodeProviders = Schema.decodeUnknownOption(Schema.Array(Schema.Struct({ providerId: Schema.String })));

const claimWelcome = FunctionImpl.make(
    spec,
    "claimWelcome",
    Effect.fn("Mail.claimWelcome")(function* claimWelcome({ language, userId }) {
        const state = yield* stateOf(userId);
        if (state?.welcomedAt != null) {
            return null;
        }
        if (!(yield* saveState(userId, state, { language, welcomedAt: yield* Clock.currentTimeMillis }))) {
            return null;
        }
        const scheduler = yield* Scheduler;
        yield* scheduler.runAfter(Duration.zero, refs.internal.mailDelivery.sendWelcome, { userId });
        return null;
    }, Effect.orDie)
);

const rememberLanguage = FunctionImpl.make(
    spec,
    "rememberLanguage",
    Effect.fn("Mail.rememberLanguage")(function* rememberLanguage({ language, userId }) {
        const state = yield* stateOf(userId);
        if (state?.language !== language) {
            yield* saveState(userId, state, { language });
        }
        return null;
    }, Effect.orDie)
);

const welcomeRecipient = FunctionImpl.make(
    spec,
    "welcomeRecipient",
    Effect.fn("Mail.welcomeRecipient")(function* welcomeRecipient({ userId }) {
        const user = yield* verifiedUser(userId);
        if (Option.isNone(user)) {
            return null;
        }
        const ctx = yield* QueryCtx;
        const accounts = yield* Effect.promise(() =>
            ctx.runQuery(components.betterAuth.adapter.findMany, {
                model: "account",
                paginationOpts: { cursor: null, numItems: 10 },
                where: [{ field: "userId", operator: "eq", value: userId }],
            })
        );
        const providers = Option.getOrElse(decodeProviders(accounts.page), () => []).map(
            ({ providerId }) => providerId
        );
        const provider: "apple" | "email" | "google" =
            providers.find((id) => id === "apple" || id === "google") ?? "email";
        const state = yield* stateOf(userId);
        return { email: user.value.email, language: state?.language ?? "en", provider };
    }, Effect.orDie)
);

const claimPro = FunctionImpl.make(
    spec,
    "claimPro",
    Effect.fn("Mail.claimPro")(function* claimPro(args) {
        const userId = args.appUserId;
        if (args.isSandbox || args.entitlementId !== PRO_ENTITLEMENT_ID || userId.startsWith(ANONYMOUS_PREFIX)) {
            return null;
        }
        const state = yield* stateOf(userId);
        if (state?.proSentAt != null) {
            return null;
        }
        const now = yield* Clock.currentTimeMillis;
        if (!(yield* saveState(userId, state, { proSentAt: now }))) {
            return null;
        }
        const scheduler = yield* Scheduler;
        yield* scheduler.runAfter(Duration.zero, refs.internal.mailDelivery.sendPro, {
            expiresAtMs: args.expiresAtMs,
            familyShared: args.ownershipType === "FAMILY_SHARED",
            productId: args.productId,
            store: args.store,
            userId,
        });
        return null;
    }, Effect.orDie)
);

const recipient = FunctionImpl.make(
    spec,
    "recipient",
    Effect.fn("Mail.recipient")(function* recipient({ userId }) {
        const found = yield* recipientOf(userId);
        return found === null ? null : { ...found, userId };
    }, Effect.orDie)
);

export default GroupImpl.make(spec).pipe(
    Layer.provide(claimWelcome),
    Layer.provide(rememberLanguage),
    Layer.provide(welcomeRecipient),
    Layer.provide(claimPro),
    Layer.provide(recipient),
    GroupImpl.finalize
);
