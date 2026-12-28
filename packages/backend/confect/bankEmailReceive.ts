import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";

import { internal } from "../convex/_generated/api";
import type { ActionCtx } from "../convex/_generated/server";
import { checkSender, splitMessage } from "./lib/bankEmailSender";
import { codeOf, MAX_RAW_BYTES, RECIPIENT_HEADER, SIGNATURE_HEADER, verifyDelivery } from "./lib/bankEmailWire";
import { bankEmailConfig } from "./lib/config";
import { forwardingRequest, GOOGLE_FORWARDING_SENDER } from "./lib/googleForwarding";
import { sha256Hex } from "./lib/sha256Hex";

const reply = (status: number, body: string) => new Response(body, { status });

const ANSWERS = {
    accepted: [202, "accepted"],
    busy: [503, "busy"],
    unknown: [404, "unknown_address"],
} as const;

/**
 * The same email delivered twice gives the same key. The sender and the check are part of it, so a forgery that
 * copies a Message-ID cannot pass for the bank's own email and hide it. So is the body, because some systems reuse
 * one Message-ID.
 */
const messageKey = Effect.fn("BankEmail.messageKey")(function* messageKey(
    raw: Uint8Array,
    { bodyStart, fields }: ReturnType<typeof splitMessage>,
    { sender, verified }: ReturnType<typeof checkSender>
) {
    const field = (name: string) => fields.find((entry) => entry.name === name)?.value ?? "";
    const body = new TextDecoder("latin1").decode(raw.subarray(bodyStart));
    return yield* sha256Hex([sender ?? "", verified, field("message-id"), field("date"), body].join("\n"));
});

/** Only apps/inbox can call this. It answers before anything is read, and never says why an email was dropped. */
export const receiveBankEmail = Effect.fn("BankEmail.receive")(function* receiveBankEmail(
    ctx: Pick<ActionCtx, "runMutation">,
    request: Request
) {
    const { domain, secret } = yield* bankEmailConfig;
    if (Option.isNone(secret) || Option.isNone(domain)) {
        return reply(503, "not_configured");
    }
    if (Number(request.headers.get("Content-Length") ?? 0) > MAX_RAW_BYTES) {
        return reply(413, "too_large");
    }
    const raw = yield* Effect.promise(() => request.arrayBuffer());
    if (raw.byteLength > MAX_RAW_BYTES) {
        return reply(413, "too_large");
    }
    const recipient = request.headers.get(RECIPIENT_HEADER) ?? "";
    const signature = request.headers.get(SIGNATURE_HEADER) ?? "";
    const now = yield* Clock.currentTimeMillis;
    const signed = yield* Effect.promise(() =>
        verifyDelivery(Redacted.value(secret.value), { raw, recipient, signature }, now)
    );
    if (!signed) {
        return reply(401, "unauthorized");
    }
    const code = codeOf(recipient, domain.value);
    if (code === null) {
        return reply(...ANSWERS.unknown);
    }
    const bytes = new Uint8Array(raw);
    const message = splitMessage(bytes);
    const check = checkSender(message.fields);
    const fromGoogle = check.verified && check.sender === GOOGLE_FORWARDING_SENDER;
    const args = {
        code,
        forwarding: fromGoogle ? yield* forwardingRequest(raw) : undefined,
        key: yield* messageKey(bytes, message, check),
        raw: check.verified && !fromGoogle ? raw : undefined,
        sender: check.sender,
    };
    const outcome = yield* Effect.promise(() => ctx.runMutation(internal.bankEmail.accept, args));
    const [status, body] = ANSWERS[outcome];
    return reply(status, body);
});
