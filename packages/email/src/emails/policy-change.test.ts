import { expect, test } from "vite-plus/test";

import { policyChangeEmail } from "./policy-change";

const render = (document: "privacy" | "terms", language: "en" | "fr") =>
    policyChangeEmail({
        documents: [{ changes: [{ label: "Invites" }], document }],
        effectiveAtMs: Date.UTC(2027, 0, 1),
        email: "ana@example.com",
        language,
        sentAtMs: Date.UTC(2026, 11, 13),
        timeZone: "UTC",
    });

test("links to the document in the reader's language", async () => {
    const { text } = await render("terms", "fr");
    expect(text).toContain("https://tryoutlayr.com/fr/terms");
});

test("a framed notice keeps the effective date and the policy link", async () => {
    const { subject, text } = await policyChangeEmail({
        documents: [{ changes: [{ label: "Where your data is stored" }], document: "privacy" }],
        effectiveAtMs: Date.UTC(2027, 0, 1),
        email: "ana@example.com",
        framing: { lead: ["We moved our servers."], preview: "Why.", subject: "Your data moved" },
        language: "en",
        sentAtMs: Date.UTC(2026, 11, 13),
        timeZone: "UTC",
    });
    expect(subject).toBe("Your data moved");
    expect(text).toContain("1 January 2027");
    expect(text).toContain("https://tryoutlayr.com/privacy");
});

test("a notice sent on or after its date says it is already in effect", async () => {
    const send = (sentAtMs: number) =>
        policyChangeEmail({
            documents: [{ changes: [{ label: "Invites" }], document: "terms" }],
            effectiveAtMs: Date.UTC(2026, 11, 12),
            email: "ana@example.com",
            language: "en",
            sentAtMs,
            timeZone: "UTC",
        });
    expect((await send(Date.UTC(2026, 11, 13))).text).toContain("in effect since 12 December 2026");
    expect((await send(Date.UTC(2026, 11, 12))).text).toContain("in effect since 12 December 2026");
    expect((await send(Date.UTC(2026, 11, 11))).text).toContain("take effect on 12 December 2026");
});
