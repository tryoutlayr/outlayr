import { describe, expect, it } from "vite-plus/test";

import { addressOf, checkSender, knownBank, splitMessage } from "./bankEmailSender";

const check = (...headers: string[]) =>
    checkSender(splitMessage(new TextEncoder().encode(`${headers.join("\r\n")}\r\n\r\nBody`)).fields);

const FROM = "From: Banesco <avisos@banesco.com>";
const PASS =
    "Authentication-Results: mx.cloudflare.net; dkim=pass header.d=banesco.com; dmarc=pass header.from=banesco.com";

describe("sender check", () => {
    it("trusts Cloudflare's own DMARC result", () => {
        expect(check("Received: from a by b", PASS, FROM)).toStrictEqual({
            sender: "avisos@banesco.com",
            verified: true,
        });
        // Folded, with the comments Cloudflare writes.
        expect(
            check(
                "Authentication-Results: mx.cloudflare.net;",
                "\tspf=pass (mx.cloudflare.net: domain of a@b.com designates 192.0.2.1 as permitted sender) smtp.mailfrom=a@b.com;",
                "\tdmarc=pass header.from=banesco.com policy.dmarc=reject",
                FROM
            ).verified
        ).toBeTruthy();
    });

    it.each([
        ["a pass forged below the real failure", "Authentication-Results: mx.cloudflare.net; dmarc=fail", PASS, FROM],
        [
            "a pass forged below another server's field",
            "Authentication-Results: mx.example.com; dmarc=pass",
            PASS,
            FROM,
        ],
        [
            "a server that only starts like Cloudflare's",
            PASS.replace("cloudflare.net", "cloudflare.net.example.com"),
            FROM,
        ],
        ["SPF and DKIM without DMARC", "Authentication-Results: mx.cloudflare.net; spf=pass; dkim=pass", FROM],
        ["DMARC for another domain", PASS.replace("header.from=banesco.com", "header.from=example.com"), FROM],
        ["a result that only starts with pass", PASS.replace("dmarc=pass", "dmarc=passed"), FROM],
        [
            "a pass inside the envelope sender Cloudflare quotes",
            "Authentication-Results: mx.cloudflare.net; spf=pass (domain of x; dmarc=pass header.from=banesco.com) smtp.mailfrom=x; dmarc=fail",
            FROM,
        ],
        [
            "an envelope sender that closes Cloudflare's comment",
            "Authentication-Results: mx.cloudflare.net; spf=pass (domain of x); dmarc=pass header.from=banesco.com; (); dmarc=fail header.from=banesco.com",
            FROM,
        ],
        ["two From fields", PASS, "From: x@example.com", FROM],
        ["two addresses in From", PASS, "From: avisos@banesco.com, x@example.com"],
        ["no result at all", FROM],
        ["the sender's result when Cloudflare left none", "Received: from a by b", "X-CF-SpamH-Score: 0", PASS, FROM],
        ["a result below another server's Received", "Received: from a by b", "Received: from c by d", PASS, FROM],
        ["a pass that names no domain", "Authentication-Results: mx.cloudflare.net; dmarc=pass", FROM],
    ])("refuses %s", (_, ...headers) => {
        expect(check(...headers).verified).toBeFalsy();
    });

    it("reads the address, not the name a sender chose", () => {
        expect(addressOf('"avisos@banesco.com" <x@example.com>')).toBe("x@example.com");
        expect(addressOf("avisos@banesco.com <x@example.com>")).toBeNull();
    });

    it("does not take a lookalike domain for a bank", () => {
        expect(knownBank("avisos@mail.banesco.com")).toBe("Banesco");
        expect(knownBank("avisos@banesco.com.example.com")).toBeNull();
        expect(knownBank("avisos@mibanesco.com")).toBeNull();
    });
});
