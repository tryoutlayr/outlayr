import * as Console from "effect/Console";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import type * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as HttpIncomingMessage from "effect/http/HttpIncomingMessage";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";

import { postHogCaptureConfig, postHogEraseConfig, postHogProjectUrl } from "./config";
import type { PostHogConfig } from "./config";
import { outboundHttp } from "./http";

const POSTHOG_TIMEOUT = Duration.seconds(10);

export const BACKEND_DISTINCT_ID = "outlayr-backend";

interface CaptureEvent {
    distinct_id: string;
    event: string;
    properties: object;
    timestamp?: string;
    uuid?: string;
}

export const capturePostHogEvent = Effect.fn("PostHog.capture")(function* capturePostHogEvent(
    event: CaptureEvent | { batch: readonly CaptureEvent[] },
    timeout: Duration.Input = POSTHOG_TIMEOUT
) {
    const config = yield* postHogCaptureConfig;
    if (Option.isNone(config)) {
        return Option.none<HttpClientResponse.HttpClientResponse>();
    }
    const request = yield* HttpClientRequest.post(`${config.value.host}/i/v0/e/`).pipe(
        HttpClientRequest.bodyJson({ api_key: Redacted.value(config.value.key), ...event })
    );
    return Option.some(yield* HttpClient.execute(request).pipe(Effect.timeout(timeout)));
});

export type BackendAlertProperties = Readonly<Record<string, boolean | number | string>>;

/** Production keeps no Convex log history, so a PostHog alert on this event is the only signal anyone sees. */
export const captureBackendAlert = (event: string, properties: BackendAlertProperties) =>
    capturePostHogEvent(
        { distinct_id: BACKEND_DISTINCT_ID, event, properties: { $process_person_profile: false, ...properties } },
        POSTHOG_TIMEOUT
    ).pipe(
        Effect.flatMap(
            Option.match({
                onNone: () => Console.error(`[posthog] ${event} not sent: no capture token`).pipe(Effect.as(false)),
                onSome: (response) =>
                    response.status >= 200 && response.status < 300
                        ? Effect.succeed(true)
                        : Console.error(`[posthog] ${event} failed with HTTP ${response.status}`).pipe(
                              Effect.as(false)
                          ),
            })
        ),
        Effect.catchCause((cause) => Console.error(`[posthog] ${event} failed`, cause).pipe(Effect.as(false))),
        Effect.provide(outboundHttp)
    );

export class PostHogError extends Schema.TaggedError<PostHogError>()("PostHogError", {
    cause: Schema.optional(Schema.Defect()),
    reason: Schema.Literals([
        "unconfigured",
        "invalidConfig",
        "transport",
        "status",
        "invalidResponse",
        "deletionErrors",
    ]),
    status: Schema.optional(Schema.Number),
}) {
    override get message(): string {
        switch (this.reason) {
            case "invalidConfig": {
                return "PostHog erasure requires a valid region and complete credentials for each configured project";
            }
            case "unconfigured": {
                return "POSTHOG_PERSONAL_API_KEY and POSTHOG_PROJECT_ID are not set; the analytics person cannot be erased";
            }
            case "status": {
                return `PostHog person erase failed with ${this.status}`;
            }
            case "deletionErrors": {
                return "PostHog reported deletion errors for the person";
            }
            case "invalidResponse": {
                return "PostHog person erase returned an unexpected response";
            }
            default: {
                return "PostHog person erase request failed";
            }
        }
    }
}

const decodeBulkDeleteResponse = HttpIncomingMessage.schemaBodyJson(
    Schema.Struct({ deletion_errors: Schema.Array(Schema.Unknown) })
);

const transport = (cause: unknown) => new PostHogError({ cause, reason: "transport" });

export const postHogEraseTargets = Effect.gen(function* postHogEraseTargets() {
    const { current, legacy, token } = yield* postHogEraseConfig;
    const primary = Option.all(current);
    const hasLegacy =
        Option.isSome(legacy.region) || Option.isSome(legacy.personalApiKey) || Option.isSome(legacy.projectId);
    if (Option.isNone(primary)) {
        // Guest retirement only skips erasure when this deployment has no PostHog integration.
        const absent =
            !hasLegacy &&
            Option.isNone(token) &&
            Option.isNone(current.personalApiKey) &&
            Option.isNone(current.projectId);
        return yield* new PostHogError({ reason: absent ? "unconfigured" : "invalidConfig" });
    }
    if (!hasLegacy) {
        return [primary.value];
    }
    const previous = Option.all(legacy);
    if (Option.isNone(previous)) {
        return yield* new PostHogError({ reason: "invalidConfig" });
    }
    return postHogProjectUrl(primary.value) === postHogProjectUrl(previous.value)
        ? [primary.value]
        : [primary.value, previous.value];
}).pipe(Effect.catchTags({ ConfigError: () => Effect.fail(new PostHogError({ reason: "invalidConfig" })) }));

const eraseInProject = Effect.fn("PostHog.eraseInProject")(
    function* eraseInProject(config: PostHogConfig, distinctId: string) {
        const request = yield* HttpClientRequest.post(`${postHogProjectUrl(config)}/persons/bulk_delete/`).pipe(
            HttpClientRequest.bearerToken(config.personalApiKey),
            HttpClientRequest.bodyJson({ delete_events: true, delete_recordings: true, distinct_ids: [distinctId] }),
            Effect.catchTags({ HttpBodyError: transport })
        );
        const response = yield* HttpClient.execute(request).pipe(Effect.catchTags({ HttpClientError: transport }));
        if (response.status < 200 || response.status >= 300) {
            return yield* new PostHogError({ reason: "status", status: response.status });
        }
        const { deletion_errors: deletionErrors } = yield* decodeBulkDeleteResponse(response).pipe(
            Effect.catchTags({
                HttpClientError: transport,
                SchemaError: (cause) => new PostHogError({ cause, reason: "invalidResponse" }),
            })
        );
        if (deletionErrors.length > 0) {
            return yield* new PostHogError({ reason: "deletionErrors" });
        }
    },
    Effect.timeout(POSTHOG_TIMEOUT),
    Effect.catchTags({ TimeoutError: transport })
);

export const erasePostHogPerson = Effect.fn("PostHog.erasePerson")(function* erasePostHogPerson(distinctId: string) {
    const projects = yield* postHogEraseTargets;
    for (const project of projects) {
        yield* eraseInProject(project, distinctId);
    }
});
