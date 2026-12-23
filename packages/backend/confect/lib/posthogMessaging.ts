import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpIncomingMessage from "effect/http/HttpIncomingMessage";
import * as Option from "effect/Option";
import { isNumber } from "effect/Predicate";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";

import { postHogCaptureConfig, postHogConfig, postHogMessagingKey, postHogProjectUrl } from "./config";
import { outboundHttp } from "./http";
import { afterUpstreamWrite } from "./lateWrites";
import { capturePostHogEvent } from "./posthog";

const messagingConfig = Effect.gen(function* messagingConfig() {
    const project = yield* postHogConfig;
    const capture = yield* postHogCaptureConfig;
    const key = yield* postHogMessagingKey;
    if (
        Option.isNone(project) ||
        Option.isNone(capture) ||
        Option.isNone(key) ||
        !project.value.projectId.trim() ||
        !Redacted.value(project.value.personalApiKey).trim() ||
        !Redacted.value(capture.value.key).trim() ||
        !Redacted.value(key.value).trim()
    ) {
        return null;
    }
    return { url: postHogProjectUrl(project.value), read: project.value.personalApiKey, write: key.value };
}).pipe(Effect.catchTags({ ConfigError: () => Effect.succeed(null) }));

export const newsAvailable = messagingConfig.pipe(Effect.map((config) => config !== null));

const decodePreferences = HttpIncomingMessage.schemaBodyJson(
    Schema.Struct({
        identifier: Schema.String,
        all_marketing: Schema.NullOr(Schema.Boolean),
    })
);
const decodePage = HttpIncomingMessage.schemaBodyJson(
    Schema.Struct({
        next: Schema.NullOr(Schema.String),
        results: Schema.Array(Schema.Struct({ identifier: Schema.String, updated_at: Schema.String })),
    })
);

// Transport errors may contain the bearer token, query address or request body.
export const liftOptOut = Effect.fn("PostHog.liftOptOut")(
    function* liftOptOut(email: string) {
        const config = yield* messagingConfig;
        if (!config) {
            return 503;
        }
        const response = yield* HttpClientRequest.post(`${config.url}/messaging/preferences/`).pipe(
            HttpClientRequest.bearerToken(config.write),
            HttpClientRequest.bodyJson({ identifier: email, all_marketing: true }),
            Effect.flatMap(HttpClient.execute)
        );
        if (response.status !== 200) {
            return response.status;
        }
        const result = yield* decodePreferences(response);
        return result.identifier === email && result.all_marketing === true ? 200 : 502;
    },
    Effect.timeout(Duration.seconds(10)),
    Effect.catchCause(() => Effect.succeed(503)),
    Effect.provide(outboundHttp)
);

const uncertain = (status: number) => status >= 500;

export const writeNewsProperties = Effect.fn("PostHog.writeNewsProperties")(function* writeNewsProperties(
    userId: string,
    contact: { email: string; language: string; plan: "free" | "pro" } | null
) {
    const properties = contact
        ? {
              $set: {
                  email: contact.email,
                  product_emails: true,
                  email_language: contact.language,
                  email_plan: contact.plan,
              },
          }
        : { $unset: ["email", "product_emails", "email_language", "email_plan"] };
    return yield* capturePostHogEvent({ distinct_id: userId, event: "$set", properties }).pipe(
        Effect.map((response) => (Option.isSome(response) ? response.value.status : 503)),
        Effect.catchCause(() => Effect.succeed(503)),
        afterUpstreamWrite(userId, uncertain),
        Effect.provide(outboundHttp)
    );
});

export const optOutPage = Effect.fn("PostHog.optOutPage")(
    function* optOutPage(page: number, search?: string) {
        const config = yield* messagingConfig;
        if (!config) {
            return yield* Effect.fail(503);
        }
        const request = HttpClientRequest.get(`${config.url}/messaging_preferences/opt_outs/`).pipe(
            HttpClientRequest.bearerToken(config.read),
            HttpClientRequest.setUrlParams({ page: String(page), page_size: "100", ...(search && { search }) })
        );
        const response = yield* HttpClient.execute(request);
        if (response.status !== 200) {
            return yield* Effect.fail(response.status);
        }
        const data = yield* decodePage(response);
        const entries = data.results.map(({ identifier, updated_at }) => ({
            email: identifier,
            at: Date.parse(updated_at),
        }));
        if (entries.some(({ at }) => !Number.isFinite(at))) {
            return yield* Effect.fail(502);
        }
        return { entries, more: data.next !== null };
    },
    Effect.timeout(Duration.seconds(10)),
    Effect.mapError((error) => (isNumber(error) ? error : 503)),
    Effect.provide(outboundHttp)
);

export const optOutAt = Effect.fn("PostHog.optOutAt")(function* optOutAt(email: string) {
    for (let page = 1; ; page += 1) {
        const { entries, more } = yield* optOutPage(page, email);
        const match = entries.find((entry) => entry.email === email);
        if (match || !more) {
            return match?.at ?? null;
        }
    }
});
