import { describe, expect, it } from "vite-plus/test";

import { bankSenders, googleLink, guideStep, readGuide, ruleEmail, setupStage, writeGuide } from "./bank-emails";
import type { Guide } from "./bank-emails";

const guide: Guide = { at: 1000, senders: ["banesco.com"], service: "gmail", step: 2 };
const saved = (each: Guide | null) => Object.values(writeGuide(each))[0] ?? null;

describe("saved guide", () => {
    it("resumes where another device left it, and starts over on text it cannot place", () => {
        expect(readGuide(saved(guide))).toStrictEqual(guide);
        expect(readGuide('{"service":"gmail","step":2}')).toBeNull();
        expect(readGuide(saved({ ...guide, service: "outlook", step: 5 }))).toBeNull();
    });

    it("moves past the address step only once Google answered", () => {
        expect(guideStep(guide, null)).toBe(2);
        expect(guideStep(guide, 1500)).toBe(3);
        expect(guideStep(guide, 900)).toBe(2);
        expect(guideStep({ ...guide, service: "outlook" }, 1500)).toBe(2);
    });

    it("does not ask again after the user kept it manual", () => {
        expect(setupStage(5000, null)).toBe("landed");
        expect(setupStage(5000, saved(null))).toBe("manage");
        expect(setupStage(null, saved(guide))).toBe("resume");
        expect(setupStage(5000, saved({ ...guide, step: 6 }))).toBe("watching");
    });
});

describe("banks preselected for the rule", () => {
    it("are the ones an account is named after, not ones that share a common word", () => {
        const held = bankSenders(["Provincial Bs", "Banco Mercantil", "Tarjeta de crédito", "Efectivo"])
            .filter((bank) => bank.held)
            .map(({ name }) => name);
        expect(held).toStrictEqual(["Mercantil", "BBVA Provincial"]);
    });
});

describe("the first email a rule sent", () => {
    const email = { entryId: "e1", receivedAt: 2000, sender: "alerts@banesco.com", status: "filed" };

    const listed = ["banesco.com"];

    it("is never one forwarded by hand, one from before the rule, or one that failed the sender check", () => {
        expect(ruleEmail([{ ...email, sender: "ana@example.com" }], listed, 1000)).toBeNull();
        expect(ruleEmail([{ ...email, receivedAt: 900 }], listed, 1000)).toBeNull();
        expect(ruleEmail([{ ...email, status: "unverified" }], listed, 1000)).toBeNull();
        expect(ruleEmail([email], listed, 1000)).toBe(email);
    });

    it("comes from a bank this rule names, not from another rule's alert or a lookalike", () => {
        const from = (sender: string) => ruleEmail([{ ...email, sender }], listed, 1000);
        expect(from("alerts@mail.banesco.com")).not.toBeNull();
        expect(from("alerts@bancamiga.com")).toBeNull();
        expect(from("alerts@notbanesco.com")).toBeNull();
        expect(from("alerts@banesco.com.example.com")).toBeNull();
    });
});

describe("Google's confirmation link", () => {
    it("opens only on Google over https", () => {
        expect(googleLink("https://mail-settings.google.com/mail/vf-1")).not.toBeNull();
        expect(googleLink("https://mail.google.com.example.com/mail/vf-1")).toBeNull();
        expect(googleLink("https://notgoogle.com/vf")).toBeNull();
        expect(googleLink("http://mail.google.com/mail/vf-1")).toBeNull();
    });
});
