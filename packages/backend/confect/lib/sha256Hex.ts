import * as Effect from "effect/Effect";

export const sha256HexOfBytes = Effect.fn("Sha256.hexOfBytes")(function* sha256HexOfBytes(
    value: Uint8Array<ArrayBuffer>
) {
    const bytes = yield* Effect.promise(() => crypto.subtle.digest("SHA-256", value));
    return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
});

export const sha256Hex = (value: string) => sha256HexOfBytes(new TextEncoder().encode(value));
