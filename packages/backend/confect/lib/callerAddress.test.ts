import * as Option from "effect/Option";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { callerAddress } from "./callerAddress";

const keyFor = (value: string) => Option.getOrNull(callerAddress(new Headers({ "cf-connecting-ip": value })));

describe("callerAddress", () => {
    it("gives every address in one IPv6 /64 the same key, however it is written", () => {
        expect(keyFor("2001:DB8:0:a::1")).toBe("2001:db8:0:a::/64");
        expect(keyFor("2001:0db8:0000:000a:ffff:1:2:3")).toBe("2001:db8:0:a::/64");
        expect(keyFor("2001:db8::")).toBe("2001:db8:0:0::/64");
        expect(keyFor("::1")).toBe("0:0:0:0::/64");
    });

    it("can cut IPv6 to the /48 a site is given", () => {
        const headers = new Headers({ "cf-connecting-ip": "2001:db8:7:a::1" });
        expect(Option.getOrNull(callerAddress(headers, 48))).toBe("2001:db8:7::/48");
        expect(Option.getOrNull(callerAddress(new Headers({ "cf-connecting-ip": "2001:db8:7:b::9" }), 48))).toBe(
            "2001:db8:7::/48"
        );
    });

    it("keeps IPv4 whole and ignores what is not an address", () => {
        expect(keyFor(" 203.0.113.7 ")).toBe("203.0.113.7");
        expect(keyFor("1:2:3:4:5:6:7:8:9")).toBeNull();
        expect(keyFor("1::2::3")).toBeNull();
        expect(keyFor("999.1.1.1")).toBeNull();
        expect(Option.getOrNull(callerAddress(new Headers()))).toBeNull();
    });

    it("ignores untrusted forwarding headers even without a Cloudflare address", () => {
        const headers = new Headers({
            "true-client-ip": "192.0.2.1",
            "x-forwarded-for": "192.0.2.2",
            "x-real-ip": "192.0.2.3",
        });
        expect(Option.getOrNull(callerAddress(headers))).toBeNull();
    });
});

describe("callerAddress behind the web proxy", () => {
    const secret = "test-proxy-secret";
    const proxy = "203.0.113.7";
    const forwarded = { "cf-connecting-ip": proxy, "x-outlayr-client-ip": "192.0.2.1" };

    beforeEach(() => {
        vi.stubEnv("AUTH_PROXY_SECRET", secret);
    });

    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it("keys authenticated requests by client IPv4 or the requested IPv6 prefix", () => {
        const headers = new Headers({ ...forwarded, "x-outlayr-proxy-secret": secret });
        expect(Option.getOrNull(callerAddress(headers))).toBe("192.0.2.1");
        headers.set("x-outlayr-client-ip", "2001:db8:7:a::1");
        expect(Option.getOrNull(callerAddress(headers))).toBe("2001:db8:7:a::/64");
        expect(Option.getOrNull(callerAddress(headers, 48))).toBe("2001:db8:7::/48");
    });

    it("ignores a client IP without a proxy secret header", () => {
        expect(Option.getOrNull(callerAddress(new Headers(forwarded)))).toBe(proxy);
    });

    it.each(["fake-proxy-secret", "", "test-proxy"])("rejects the incorrect proxy secret %j", (provided) => {
        const headers = new Headers({ ...forwarded, "x-outlayr-proxy-secret": provided });
        expect(Option.getOrNull(callerAddress(headers))).toBe(proxy);
    });

    it.each([undefined, ""])("disables proxy trust when the configured secret is %j", (configured) => {
        vi.stubEnv("AUTH_PROXY_SECRET", configured);
        const headers = new Headers({ ...forwarded, "x-outlayr-proxy-secret": secret });
        expect(Option.getOrNull(callerAddress(headers))).toBe(proxy);
        headers.set("x-outlayr-proxy-secret", "");
        expect(Option.getOrNull(callerAddress(headers))).toBe(proxy);
    });

    it("falls back to Cloudflare when the authenticated client IP is malformed", () => {
        const headers = new Headers({
            "cf-connecting-ip": proxy,
            "x-outlayr-client-ip": "1::2::3",
            "x-outlayr-proxy-secret": secret,
        });
        expect(Option.getOrNull(callerAddress(headers))).toBe(proxy);
    });
});
