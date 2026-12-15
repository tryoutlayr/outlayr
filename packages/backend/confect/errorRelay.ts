import { constantTimeEqual } from "better-auth/crypto";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as SchemaGetter from "effect/SchemaGetter";

import { internal } from "../convex/_generated/api";
import type { ActionCtx } from "../convex/_generated/server";
import { MAX_CRASH_USERS } from "./analyticsChoices.spec";
import { postHogErrorRelayKey } from "./lib/config";
import { outboundHttp } from "./lib/http";
import { eraseIfDeleted, unsettled } from "./lib/lateWrites";
import { capturePostHogEvent } from "./lib/posthog";

const decodeEnvelope = Schema.decodeUnknownOption(
    Schema.fromJsonString(
        Schema.Struct({ api_key: Schema.optional(Schema.Unknown), batch: Schema.optional(Schema.Unknown) })
    )
);
const isKey = Schema.is(Schema.String);
const isBatch = Schema.is(Schema.Array(Schema.Unknown));

// Convex validator errors can append the entire rejected object after the first line, and wrong-table errors put
// document IDs (account IDs included) on the first line itself. Emails go before IDs, or an ID-length local part
// would become `[id]@domain` and keep the domain.
function scrub(message: string) {
    const [firstLine = ""] = message.split(/\r?\n/u, 1);
    return firstLine
        .replaceAll(/\b[a-z][\d+.a-z-]*:\/\/\S+/giu, "[url]")
        .replaceAll(/[\p{L}\p{N}._%+'-]{1,64}@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu, "[email]")
        .replaceAll(/\b[\da-z]{31,37}\b/gu, "[id]")
        .replaceAll(/\S+/gu, (word) => {
            const query = word.search(/[?#]/u);
            return query > 0 && /[./:]/u.test(word.slice(0, query)) ? word.slice(0, query) : word;
        })
        .slice(0, 300);
}

const Message = Schema.String.pipe(
    Schema.decodeTo(Schema.String, {
        decode: SchemaGetter.transform(scrub),
        encode: SchemaGetter.transform((value) => value),
    })
);
const text = Schema.optional(Schema.String);
const strings = Schema.optional(Schema.Array(Schema.String));
const Frame = Schema.Struct({
    platform: text,
    lang: text,
    filename: Schema.optional(Schema.NullOr(Schema.String)),
    function: text,
    lineno: Schema.optional(Schema.NullOr(Schema.Number)),
    colno: Schema.optional(Schema.NullOr(Schema.Number)),
    in_app: Schema.optional(Schema.Boolean),
});
const Exception = Schema.Struct({
    type: Schema.String,
    value: Message,
    mechanism: Schema.optional(Schema.Struct({ type: text, handled: Schema.optional(Schema.Boolean) })),
    stacktrace: Schema.optional(Schema.Struct({ type: text, frames: Schema.Array(Frame) })),
});

// Decode each event separately so a malformed exception cannot discard its neighbors.
const decodeEvent = Schema.decodeUnknownOption(
    Schema.Struct({
        distinct_id: Schema.String,
        event: Schema.Literal("$exception"),
        timestamp: Schema.String,
        properties: Schema.Struct({
            $exception_list: Schema.Array(Exception),
            $exception_values: Schema.optional(Schema.Array(Message)),
            $exception_level: text,
            $exception_types: strings,
            $exception_sources: strings,
            $exception_functions: strings,
            $lib: text,
            $lib_version: text,
            convex_function: text,
            convex_function_type: text,
            convex_function_runtime: text,
            convex_deployment: Schema.optional(Schema.NullOr(Schema.String)),
            convex_deployment_type: Schema.optional(Schema.NullOr(Schema.String)),
            convex_request_id: text,
        }),
    })
);

function subject(identifier: string) {
    const separator = identifier.lastIndexOf("|");
    return separator === -1 ? "" : identifier.slice(separator + 1);
}

const failure = (status: 400 | 401 | 502 | 503) =>
    Effect.logWarning("PostHog error relay failed").pipe(
        Effect.annotateLogs({ status }),
        Effect.as(new Response(null, { status }))
    );

export const errorRelay = Effect.fn("ErrorRelay.receive")(
    function* errorRelay(ctx: ActionCtx, request: Request, route: "decide" | "events") {
        const key = yield* postHogErrorRelayKey;
        if (Option.isNone(key)) {
            return yield* failure(503);
        }
        const envelope = decodeEnvelope(yield* Effect.promise(() => request.text()));
        if (Option.isNone(envelope)) {
            return yield* failure(400);
        }
        const { api_key: apiKey, batch } = envelope.value;
        if (!isKey(apiKey) || !constantTimeEqual(apiKey, Redacted.value(key.value))) {
            return yield* failure(401);
        }
        if (route === "decide") {
            return new Response(null);
        }
        if (!isBatch(batch)) {
            return yield* failure(400);
        }
        const events = batch.flatMap((event) => Option.toArray(decodeEvent(event)));
        if (events.length !== batch.length) {
            yield* Effect.logWarning("PostHog error relay dropped invalid events").pipe(
                Effect.annotateLogs({ count: batch.length - events.length })
            );
        }
        if (events.length === 0) {
            return new Response(null);
        }

        // Subjects beyond the lookup budget stay anonymous along with deployment-only errors.
        const subjects = events.map((event) => subject(event.distinct_id));
        const userIds = [...new Set(subjects.filter(Boolean))].slice(0, MAX_CRASH_USERS);
        const linked = new Set(
            yield* Effect.promise(() => ctx.runQuery(internal.analyticsChoices.crashReportUsers, { userIds }))
        );
        const rewritten = events.map(({ event, timestamp, properties }, index) => {
            const userId = subjects[index];
            const link = userId && linked.has(userId);
            return {
                event,
                timestamp,
                distinct_id: link ? userId : crypto.randomUUID(),
                properties: link ? properties : { ...properties, $process_person_profile: false },
            };
        });
        const response = yield* capturePostHogEvent({ batch: rewritten }).pipe(
            Effect.onExit((exit) => {
                if (Exit.isSuccess(exit) && Option.isNone(exit.value)) {
                    return Effect.void;
                }
                const failed = Exit.isFailure(exit) || Option.exists(exit.value, unsettled);
                return Effect.all(
                    [...linked].map((userId) =>
                        Effect.promise(() => eraseIfDeleted(ctx, userId, failed)).pipe(
                            Effect.catchCause(() => Effect.logWarning("PostHog error relay erasure check failed"))
                        )
                    ),
                    { concurrency: 8, discard: true }
                );
            })
        );
        if (Option.isNone(response)) {
            return yield* failure(503);
        }
        if (response.value.status < 200 || response.value.status >= 300) {
            return yield* failure(502);
        }
        return new Response(null);
    },
    Effect.provide(outboundHttp),
    // An exception escaping this handler would feed back into the same stream.
    Effect.catchCause(() => failure(502))
);
