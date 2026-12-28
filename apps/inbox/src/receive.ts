import {
    BANK_EMAIL_PATH,
    codeOf,
    MAX_RAW_BYTES,
    RECIPIENT_HEADER,
    SIGNATURE_HEADER,
    sign,
} from "@outlayr/backend/confect/lib/bankEmailWire";

export interface InboxEnv {
    BANK_EMAIL_SECRET: string;
    CONVEX_SITE_URL: string;
    /** May edit Email Routing rules on one zone, and nothing else. */
    EMAIL_RULES_TOKEN: string;
    /** The backend's BANK_EMAIL_DOMAIN must match. */
    INBOX_DOMAIN: string;
    /** This Worker's own name, which every rule it manages points to. */
    WORKER_NAME: string;
    ZONE_ID: string;
}

export type IncomingEmail = Pick<ForwardableEmailMessage, "raw" | "rawSize" | "setReject" | "to">;

const DELIVERY_TIMEOUT_MS = 20_000;
// The same words for a malformed address and an unknown one, so a refusal says nothing about which exist.
const NO_SUCH_ADDRESS = "Address does not exist";

/**
 * Anything but a code at our domain is refused before its body is read, whatever rule led here. A thrown error
 * becomes a temporary failure, and the sending server tries again. Errors never name the address.
 */
export async function receive(message: IncomingEmail, env: InboxEnv) {
    const recipient = message.to.toLowerCase();
    if (codeOf(recipient, env.INBOX_DOMAIN) === null) {
        message.setReject(NO_SUCH_ADDRESS);
        return;
    }
    if (message.rawSize > MAX_RAW_BYTES) {
        message.setReject("Message too large");
        return;
    }
    const raw = await new Response(message.raw).arrayBuffer();
    const response = await fetch(new URL(BANK_EMAIL_PATH, env.CONVEX_SITE_URL), {
        body: raw,
        headers: {
            "content-type": "message/rfc822",
            [RECIPIENT_HEADER]: recipient,
            [SIGNATURE_HEADER]: await sign(env.BANK_EMAIL_SECRET, recipient, raw, Date.now()),
        },
        method: "POST",
        signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
    });
    // A plain 404 is also what a backend without this route answers, and that must not bounce anyone's mail.
    if (response.status === 404 && (await response.text()) === "unknown_address") {
        message.setReject(NO_SUCH_ADDRESS);
        return;
    }
    if (!response.ok) {
        throw new Error(`The backend answered ${response.status}`);
    }
}
