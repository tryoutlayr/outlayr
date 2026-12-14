import { describe, expect, it } from "vite-plus/test";

import { forAuthProxy } from "./auth-proxy.server";

const url = "https://app.example.com/api/auth/sign-in/email?next=/";
const headers = {
    "cf-connecting-ip": "203.0.113.7",
    "x-outlayr-client-ip": "192.0.2.1",
    "x-outlayr-extra": "spoofed",
    "x-outlayr-proxy-secret": "client-supplied",
};

describe("forAuthProxy", () => {
    it("replaces spoofed headers with the server secret and Cloudflare client IP", async () => {
        const forwarded = await forAuthProxy(new Request(url, { headers }), "test-proxy-secret");
        expect(forwarded.headers.get("x-outlayr-proxy-secret")).toBe("test-proxy-secret");
        expect(forwarded.headers.get("x-outlayr-client-ip")).toBe("203.0.113.7");
        expect(forwarded.headers.has("x-outlayr-extra")).toBe(false);
        expect(forwarded.headers.has("cf-connecting-ip")).toBe(false);
    });

    it.each([undefined, ""])("strips all reserved headers and keeps Cloudflare's IP with secret %j", async (secret) => {
        const forwarded = await forAuthProxy(new Request(url, { headers }), secret);
        expect(forwarded.headers.has("x-outlayr-client-ip")).toBe(false);
        expect(forwarded.headers.has("x-outlayr-proxy-secret")).toBe(false);
        expect(forwarded.headers.has("x-outlayr-extra")).toBe(false);
        expect(forwarded.headers.get("cf-connecting-ip")).toBe("203.0.113.7");
    });

    it("preserves the POST target and body when rewriting headers", async () => {
        const body = JSON.stringify({ email: "test@example.com" });
        const request = new Request(url, { body, headers, method: "POST" });
        const forwarded = await forAuthProxy(request, "test-proxy-secret");
        expect(forwarded.method).toBe("POST");
        expect(forwarded.url).toBe(url);
        expect(await forwarded.text()).toBe(body);
    });
});
