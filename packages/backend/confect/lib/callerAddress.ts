import * as Option from "effect/Option";

const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
const HEXTET = /^[\da-f]{1,4}$/i;
const IPV6_HEXTETS = 8;
const HEXTET_BITS = 16;

const ipv6Prefix = (address: string, bits: number) => {
    const halves = address.split("::");
    if (halves.length > 2) {
        return Option.none<string>();
    }
    const [head = "", tail] = halves;
    const left = head === "" ? [] : head.split(":");
    const right = tail === undefined || tail === "" ? [] : tail.split(":");
    const missing = IPV6_HEXTETS - left.length - right.length;
    const wellFormed =
        [...left, ...right].every((part) => HEXTET.test(part)) && (tail === undefined ? missing === 0 : missing > 0);
    if (!wellFormed) {
        return Option.none<string>();
    }
    const prefix = [...left, ...Array.from({ length: missing }, () => "0"), ...right]
        .slice(0, bits / HEXTET_BITS)
        .map((part) => Number.parseInt(part, 16).toString(16));
    return Option.some(`${prefix.join(":")}::/${bits}`);
};

const parseAddress = (value: string | null, ipv6Bits: 48 | 64) => {
    const address = value?.trim() ?? "";
    if (IPV4.test(address)) {
        return Option.some(address);
    }
    return address.includes(":") ? ipv6Prefix(address, ipv6Bits) : Option.none<string>();
};

const encoder = new TextEncoder();

const matchesSecret = (provided: string, expected: string) => {
    const left = encoder.encode(provided);
    const right = encoder.encode(expected);
    const length = Math.max(left.length, right.length);
    let difference = Math.abs(left.length - right.length);
    for (let index = 0; index < length; index += 1) {
        difference += Math.abs((left[index] ?? 0) - (right[index] ?? 0));
    }
    return difference === 0;
};

/**
 * Cloudflare sets `cf-connecting-ip`, but on web sign-in it names the app server, which forwards the visitor in
 * `x-outlayr-client-ip`, trusted only with `AUTH_PROXY_SECRET`. IPv6 is cut to its /64, as one host usually holds
 * the block. Email limits cut to the /48 a site is usually given: their key also names the address tried.
 */
export const callerAddress = (headers: Headers, ipv6Bits: 48 | 64 = 64) => {
    const secret = process.env.AUTH_PROXY_SECRET;
    if (secret && matchesSecret(headers.get("x-outlayr-proxy-secret") ?? "", secret)) {
        const client = parseAddress(headers.get("x-outlayr-client-ip"), ipv6Bits);
        if (Option.isSome(client)) {
            return client;
        }
    }
    return parseAddress(headers.get("cf-connecting-ip"), ipv6Bits);
};
