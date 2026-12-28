/** Shared with the Email Worker in apps/inbox, so it uses nothing beyond Web Crypto. */

// No 0, 1, i, l or o: people read this address off one screen and type it into another.
const ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";
const CODE_LENGTH = 10;
const CODE = new RegExp(`^[${ALPHABET}]{${CODE_LENGTH}}$`, "u");

// The raw message lives in one Convex document, which holds at most 1 MiB with its other fields.
export const MAX_RAW_BYTES = 900 * 1024;

export const BANK_EMAIL_PATH = "/bank-email";
export const RECIPIENT_HEADER = "x-outlayr-recipient";
export const SIGNATURE_HEADER = "x-outlayr-signature";

const TOLERANCE_SECONDS = 300;
const SIGNATURE = /^t=(\d{1,12}),v1=([\da-f]{64})$/u;

export const addressFor = (code: string, domain: string) => `${code}@${domain}`;

/** The code in an address that is exactly a code at this domain, or null. */
export function codeOf(address: string, domain: string): string | null {
    const code = address.slice(0, CODE_LENGTH);
    return CODE.test(code) && address === addressFor(code, domain) ? code : null;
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

// The recipient is signed with the message: it alone decides whose account the email reaches.
function signedBytes(timestamp: string, recipient: string, raw: ArrayBuffer) {
    const prefix = new TextEncoder().encode(`${timestamp}.${recipient}.`);
    const bytes = new Uint8Array(prefix.length + raw.byteLength);
    bytes.set(prefix);
    bytes.set(new Uint8Array(raw), prefix.length);
    return bytes;
}

export async function signDelivery(secret: string, recipient: string, raw: ArrayBuffer, nowMs: number) {
    const timestamp = String(Math.floor(nowMs / 1000));
    const mac = await crypto.subtle.sign("HMAC", await hmacKey(secret, "sign"), signedBytes(timestamp, recipient, raw));
    const hex = Array.from(new Uint8Array(mac), (byte) => byte.toString(16).padStart(2, "0")).join("");
    return `t=${timestamp},v1=${hex}`;
}

export async function verifyDelivery(
    secret: string,
    delivery: { readonly raw: ArrayBuffer; readonly recipient: string; readonly signature: string },
    nowMs: number
) {
    const [, timestamp, digest] = SIGNATURE.exec(delivery.signature) ?? [];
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
        signedBytes(timestamp, delivery.recipient, delivery.raw)
    );
}
