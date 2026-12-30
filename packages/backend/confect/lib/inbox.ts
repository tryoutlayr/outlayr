import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";

import { checkSender, splitMessage } from "./bankEmailSender";
import {
    CODE_HEADER,
    codeOf,
    MAX_RAW_BYTES,
    RECIPIENT_HEADER,
    RULE_PATHS,
    ruleSubject,
    sign,
    SIGNATURE_HEADER,
    verify,
} from "./bankEmailWire";
import type { RuleAction } from "./bankEmailWire";
import { bankEmailConfig } from "./config";
import { outboundHttp } from "./http";

/** Nothing certain happened, so the same call can be made again. The reason never names an address. */
export class InboxUnavailable extends Schema.TaggedError<InboxUnavailable>()("InboxUnavailable", {
    reason: Schema.String,
}) {}

export interface ReceivedEmail {
    readonly code: string;
    readonly raw: ArrayBuffer;
    readonly sender: string | null;
    /** The sender's domain vouches for the email. */
    readonly verified: boolean;
}

/** `accepted` also covers an email that was dropped: the sender never learns which. */
export type Outcome = "accepted" | "busy" | "unknown";

/** Whoever holds the addresses and hands over their mail. Changing providers changes only what implements this. */
export interface Inbox {
    /** An email from the provider, or the answer to a request that is not one. */
    readonly receive: (request: Request) => Effect.Effect<ReceivedEmail | Response>;
    /** Safe to repeat. `used` counts against `limit`, when the provider has one. */
    readonly register: (
        code: string
    ) => Effect.Effect<
        { readonly kind: "full" | "ready"; readonly limit: number; readonly used: number },
        InboxUnavailable
    >;
    /** Safe to repeat, also for an address that was never registered. */
    readonly remove: (code: string) => Effect.Effect<void, InboxUnavailable>;
    /** Tells the provider what became of an email. */
    readonly reply: (outcome: Outcome) => Response;
}

const answer = (status: number, body: string) => new Response(body, { status });

const REPLIES: Record<Outcome, readonly [status: number, body: string]> = {
    accepted: [202, "accepted"],
    busy: [503, "busy"],
    unknown: [404, "unknown_address"],
};

// Longer than the Worker can take: a request still running there after we gave up could undo the next one.
const RULE_TIMEOUT = "45 seconds";

const RuleAnswer = Schema.Union([
    Schema.Struct({ kind: Schema.Literals(["full", "ready"]), limit: Schema.Number, used: Schema.Number }),
    Schema.Struct({ kind: Schema.Literal("removed") }),
]);

const readAnswer = Schema.decodeUnknownEffect(Schema.fromJsonString(RuleAnswer));

const askWorker = Effect.fn("Inbox.askWorker")(function* askWorker(action: RuleAction, code: string) {
    const { secret, workerUrl } = yield* Effect.orDie(bankEmailConfig);
    if (Option.isNone(secret) || Option.isNone(workerUrl)) {
        return yield* new InboxUnavailable({ reason: "not configured" });
    }
    const now = yield* Clock.currentTimeMillis;
    const signature = yield* Effect.promise(() =>
        sign(Redacted.value(secret.value), ruleSubject(action, code), new ArrayBuffer(0), now)
    );
    const { body, status } = yield* Effect.gen(function* request() {
        const response = yield* HttpClient.execute(
            HttpClientRequest.post(new URL(RULE_PATHS[action], workerUrl.value)).pipe(
                HttpClientRequest.setHeaders({ [CODE_HEADER]: code, [SIGNATURE_HEADER]: signature })
            )
        );
        return { body: yield* response.text, status: response.status };
    }).pipe(
        Effect.timeout(RULE_TIMEOUT),
        Effect.provide(outboundHttp),
        // A span would record the headers, and one of them is the address.
        Effect.withTracerEnabled(false),
        Effect.mapError(() => new InboxUnavailable({ reason: "no answer" }))
    );
    if (status !== 200) {
        return yield* new InboxUnavailable({ reason: `${status} ${body.slice(0, 100)}` });
    }
    return yield* readAnswer(body).pipe(Effect.mapError(() => new InboxUnavailable({ reason: "unreadable answer" })));
});

/** Cloudflare Email Routing, through the Worker in apps/inbox. */
export const inbox: Inbox = {
    receive: Effect.fn("Inbox.receive")(function* receive(request: Request) {
        const { domain, secret } = yield* Effect.orDie(bankEmailConfig);
        if (Option.isNone(secret) || Option.isNone(domain)) {
            return answer(503, "not_configured");
        }
        if (Number(request.headers.get("Content-Length") ?? 0) > MAX_RAW_BYTES) {
            return answer(413, "too_large");
        }
        const raw = yield* Effect.promise(() => request.arrayBuffer());
        if (raw.byteLength > MAX_RAW_BYTES) {
            return answer(413, "too_large");
        }
        const recipient = request.headers.get(RECIPIENT_HEADER) ?? "";
        const signature = request.headers.get(SIGNATURE_HEADER) ?? "";
        const now = yield* Clock.currentTimeMillis;
        const signed = yield* Effect.promise(() =>
            verify(Redacted.value(secret.value), { body: raw, signature, subject: recipient }, now)
        );
        if (!signed) {
            return answer(401, "unauthorized");
        }
        const code = codeOf(recipient, domain.value);
        return code === null
            ? answer(...REPLIES.unknown)
            : { code, raw, ...checkSender(splitMessage(new Uint8Array(raw)).fields) };
    }),
    register: Effect.fn("Inbox.register")(function* register(code: string) {
        const result = yield* askWorker("register", code);
        return result.kind === "removed" ? yield* new InboxUnavailable({ reason: "unexpected answer" }) : result;
    }),
    remove: Effect.fn("Inbox.remove")(function* remove(code: string) {
        const { kind } = yield* askWorker("remove", code);
        if (kind !== "removed") {
            return yield* new InboxUnavailable({ reason: "unexpected answer" });
        }
    }),
    reply: (outcome) => answer(...REPLIES[outcome]),
};
