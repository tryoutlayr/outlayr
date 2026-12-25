import * as ConvexConfigProvider from "@confect/server/ConvexConfigProvider";
import { featureShippedEmail } from "@outlayr/email/feature-shipped";
import { proEmail } from "@outlayr/email/pro";
import { welcomeEmail } from "@outlayr/email/welcome";
import { SUPPORT_EMAIL } from "@outlayr/shared/urls";
import * as Clock from "effect/Clock";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { FunctionImpl, GroupImpl } from "./_generated/server";
import { QueryRunner } from "./_generated/services";
import emailOutboxSpec from "./emailOutbox.spec";
import featureRequestsSpec from "./featureRequests.spec";
import { providerFailure } from "./lib/convexError";
import { deliverEmail } from "./lib/deliverEmail";
import { EmailError } from "./lib/email";
import { emailSetup } from "./lib/emailSetup";
import { refsTo } from "./lib/refsTo";
import { sendEmail } from "./lib/sendEmail";
import mailSpec from "./mail.spec";
import spec from "./mailDelivery.spec";

const refs = refsTo({ emailOutbox: emailOutboxSpec, featureRequests: featureRequestsSpec, mail: mailSpec });

const unsent = (error: EmailError) => Console.error("[mail] not sent", error.message).pipe(Effect.as(null));

const sendWelcome = FunctionImpl.make(
    spec,
    "sendWelcome",
    Effect.fn("Mail.sendWelcome")(
        function* sendWelcome({ userId }) {
            const { runQuery } = yield* QueryRunner;
            const recipient = yield* runQuery(refs.internal.mail.welcomeRecipient, { userId });
            if (recipient === null) {
                return null;
            }
            const email = yield* Effect.promise(() => welcomeEmail(recipient));
            return yield* sendEmail(recipient.email, email).pipe(
                Effect.as(null),
                Effect.catchTags({ EmailError: unsent })
            );
        },
        Effect.provide(ConvexConfigProvider.layer),
        Effect.orDie
    )
);

const sendPro = FunctionImpl.make(
    spec,
    "sendPro",
    Effect.fn("Mail.sendPro")(
        function* sendPro({ userId, ...entitlement }) {
            const { runQuery } = yield* QueryRunner;
            const to = yield* runQuery(refs.internal.mail.recipient, { userId });
            if (to === null) {
                return null;
            }
            const email = yield* Effect.promise(() =>
                proEmail({ ...entitlement, email: to.email, language: to.language })
            );
            return yield* sendEmail(to.email, email).pipe(Effect.as(null), Effect.catchTags({ EmailError: unsent }));
        },
        Effect.provide(ConvexConfigProvider.layer),
        Effect.orDie
    )
);

const sendFeatureShipped = FunctionImpl.make(
    spec,
    "sendFeatureShipped",
    Effect.fn("Mail.sendFeatureShipped")(
        function* sendFeatureShipped({ note, requestId }) {
            const { runQuery } = yield* QueryRunner;
            const to = yield* runQuery(refs.internal.featureRequests.shippedRecipient, { requestId });
            if (to === null) {
                return null;
            }
            const email = yield* Effect.promise(() =>
                featureShippedEmail({ email: to.email, language: to.language, note, wish: to.wish })
            );
            return yield* sendEmail(to.email, { ...email, replyTo: SUPPORT_EMAIL }).pipe(
                Effect.as(null),
                Effect.catchTags({ EmailError: unsent })
            );
        },
        Effect.provide(ConvexConfigProvider.layer),
        Effect.orDie
    )
);

const deliver = FunctionImpl.make(
    spec,
    "deliver",
    Effect.fn("Mail.deliver")(
        function* deliver({ emailId }) {
            const { runQuery } = yield* QueryRunner;
            const email = yield* runQuery(refs.internal.emailOutbox.email, { emailId });
            const now = yield* Clock.currentTimeMillis;
            if (
                email === null ||
                email.notice !== undefined ||
                (email.expiresAt !== undefined && now >= email.expiresAt)
            ) {
                return null;
            }
            const setup = yield* emailSetup;
            if (setup.provider === "log") {
                return new EmailError({ provider: "log", reason: "unconfigured" }).message;
            }
            if (setup.provider === "unconfigured") {
                return new EmailError({ provider: setup.requested, reason: "unconfigured" }).message;
            }
            return yield* deliverEmail(setup, email.to, email, emailId).pipe(
                Effect.as(null),
                Effect.catchTags({
                    EmailError: (error) =>
                        error.permanent ? Effect.succeed(error.message) : providerFailure(error, Effect.fail(error)),
                })
            );
        },
        Effect.provide(ConvexConfigProvider.layer),
        Effect.orDie
    )
);

export default GroupImpl.make(spec).pipe(
    Layer.provide(sendWelcome),
    Layer.provide(sendFeatureShipped),
    Layer.provide(sendPro),
    Layer.provide(deliver),
    GroupImpl.finalize
);
