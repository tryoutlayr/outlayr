import { expect, test } from "vite-plus/test";

import { forwardingRequest } from "./googleForwarding";
import { runEdge } from "./runEdge";

const LINK = "https://mail-settings.google.com/mail/vf-%5BAbc123456789%5D-x_9";

const read = (subject: string, body: string, type = "text/plain") =>
    runEdge(
        forwardingRequest(
            new TextEncoder().encode(
                `From: forwarding-noreply@google.com\r\nSubject: ${subject}\r\nContent-Type: ${type}; charset=utf-8\r\n\r\n${body}`
            ).buffer
        )
    );

test("reads Google's confirmation in a language it was never told about", async () => {
    await expect(
        read(
            "(Gmail) Vahvistus",
            `ana.123456789@gmail.com pyytää.\r\nKoodi: 740215896\r\n${LINK}\r\nPeruuta: https://mail-settings.google.com/mail/uf-abc`
        )
    ).resolves.toStrictEqual({ code: "740215896", link: LINK, requestedBy: "ana.123456789@gmail.com" });
});

test("reads the older email, with the code in the subject", async () => {
    const { code, requestedBy } = await read("(#482913507) Gmail Forwarding Confirmation - ana@gmail.com", "Hello");
    expect({ code, requestedBy }).toStrictEqual({ code: "482913507", requestedBy: "ana@gmail.com" });
});

test.each([
    "https://mail-settings.google.com/mail/uf-abc",
    "http://mail-settings.google.com/mail/vf-abc",
    "https://mail-settings.google.com.example.com/mail/vf-abc",
    "https://mail-settings.google.com@example.com/mail/vf-abc",
    "https://www.google.com/url?q=https://example.com/mail/vf-abc",
])("never offers %s as the link to confirm", async (link) => {
    const { link: offered } = await read("Gmail", `<a href="${link}">OK</a>`, "text/html");
    expect(offered).toBeNull();
});

test("does not guess between two codes", async () => {
    const { code } = await read("Gmail", "123456789 987654321");
    expect(code).toBeNull();
});
