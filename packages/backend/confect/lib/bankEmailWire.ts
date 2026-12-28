/** Shared by the backend and the Worker in apps/inbox, so it uses nothing beyond Web Crypto. */

// No 0, 1, i, l or o: people read this address off one screen and type it into another.
const ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";
const CODE_LENGTH = 10;
const CODE = new RegExp(`^[${ALPHABET}]{${CODE_LENGTH}}$`, "u");

// The raw message lives in one Convex document, which holds at most 1 MiB with its other fields.
export const MAX_RAW_BYTES = 900 * 1024;

/** On the backend: the Worker posts each email here. */
export const BANK_EMAIL_PATH = "/bank-email";
/** On the Worker: the backend posts here to create or delete the rule of one address. */
export const RULE_PATHS = { register: "/register", remove: "/remove" } as const;
export const CODE_HEADER = "x-outlayr-code";
export const RECIPIENT_HEADER = "x-outlayr-recipient";
export const SIGNATURE_HEADER = "x-outlayr-signature";

const TOLERANCE_SECONDS = 300;
const SIGNATURE = /^t=(\d{1,12}),v1=([\da-f]{64})$/u;

export type RuleAction = keyof typeof RULE_PATHS;

/** `used` counts every rule of the zone, because Cloudflare's limit does. */
export type RuleAnswer = { kind: "full" | "ready"; limit: number; used: number } | { kind: "removed" };

/** What a rule request signs. A delivery signs an address, so neither can pass for the other. */
export const ruleSubject = (action: RuleAction, code: string) => `${action}.${code}`;

export const isCode = (value: string) => CODE.test(value);

export const addressFor = (code: string, domain: string) => `${code}@${domain}`;

/** The code in an address that is exactly a code at this domain, or null. */
export function codeOf(address: string, domain: string): string | null {
    const code = address.slice(0, CODE_LENGTH);
    return isCode(code) && address === addressFor(code, domain) ? code : null;
}

export function randomCode() {
    // Bytes past the last full run of the alphabet would favour its first letters.
    const limit = 256 - (256 % ALPHABET.length);
    let code = "";
    while (code.length < CODE_LENGTH) {
        for (const byte of crypto.getRandomValues(new Uint8Array(CODE_LENGTH))) {
            if (byte < limit && code.length < CODE_LENGTH) {
                code += ALPHABET[byte % ALPHABET.length];
            }
        }
    }
    return code;
}

const hmacKey = (secret: string, usage: "sign" | "verify") =>
    crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { hash: "SHA-256", name: "HMAC" }, false, [usage]);

// The subject is signed with the body: for a delivery it is the recipient, which alone decides whose email it is.
function signedBytes(timestamp: string, subject: string, body: ArrayBuffer) {
    const prefix = new TextEncoder().encode(`${timestamp}.${subject}.`);
    const bytes = new Uint8Array(prefix.length + body.byteLength);
    bytes.set(prefix);
    bytes.set(new Uint8Array(body), prefix.length);
    return bytes;
}

export async function sign(secret: string, subject: string, body: ArrayBuffer, nowMs: number) {
    const timestamp = String(Math.floor(nowMs / 1000));
    const mac = await crypto.subtle.sign("HMAC", await hmacKey(secret, "sign"), signedBytes(timestamp, subject, body));
    const hex = Array.from(new Uint8Array(mac), (byte) => byte.toString(16).padStart(2, "0")).join("");
    return `t=${timestamp},v1=${hex}`;
}

export async function verify(
    secret: string,
    signed: { readonly body: ArrayBuffer; readonly signature: string; readonly subject: string },
    nowMs: number
) {
    const [, timestamp, digest] = SIGNATURE.exec(signed.signature) ?? [];
    if (timestamp === undefined || digest === undefined) {
        return false;
    }
    if (Math.abs(nowMs / 1000 - Number(timestamp)) > TOLERANCE_SECONDS) {
        return false;
    }
    const mac = Uint8Array.from(digest.match(/../gu) ?? [], (pair) => Number.parseInt(pair, 16));
    return await crypto.subtle.verify(
        "HMAC",
        await hmacKey(secret, "verify"),
        mac,
        signedBytes(timestamp, signed.subject, signed.body)
    );
}
