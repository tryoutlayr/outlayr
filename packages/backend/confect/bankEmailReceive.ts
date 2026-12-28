import * as Effect from "effect/Effect";

import { internal } from "../convex/_generated/api";
import type { ActionCtx } from "../convex/_generated/server";
import { splitMessage } from "./lib/bankEmailSender";
import { forwardingRequest, GOOGLE_FORWARDING_SENDER } from "./lib/googleForwarding";
import { inbox } from "./lib/inbox";
import type { ReceivedEmail } from "./lib/inbox";
import { sha256Hex } from "./lib/sha256Hex";

/**
 * The same email delivered twice gives the same key. The sender and the check are part of it, so a forgery that
 * copies a Message-ID cannot pass for the bank's own email and hide it. So is the body, because some systems reuse
 * one Message-ID.
 */
const messageKey = Effect.fn("BankEmail.messageKey")(function* messageKey({ raw, sender, verified }: ReceivedEmail) {
    const bytes = new Uint8Array(raw);
    const { bodyStart, fields } = splitMessage(bytes);
    const field = (name: string) => fields.find((entry) => entry.name === name)?.value ?? "";
    const body = new TextDecoder("latin1").decode(bytes.subarray(bodyStart));
    return yield* sha256Hex([sender ?? "", verified, field("message-id"), field("date"), body].join("\n"));
});

/** Answers before anything is read, and never says why an email was dropped. */
export const receiveBankEmail = Effect.fn("BankEmail.receive")(function* receiveBankEmail(
    ctx: Pick<ActionCtx, "runMutation">,
    request: Request
) {
    const email = yield* inbox.receive(request);
    if (email instanceof Response) {
        return email;
    }
    const { code, raw, sender, verified } = email;
    const fromGoogle = verified && sender === GOOGLE_FORWARDING_SENDER;
    const args = {
        code,
        forwarding: fromGoogle ? yield* forwardingRequest(raw) : undefined,
        key: yield* messageKey(email),
        raw: verified && !fromGoogle ? raw : undefined,
        sender,
    };
    return inbox.reply(yield* Effect.promise(() => ctx.runMutation(internal.bankEmail.accept, args)));
});
