import { expect, test } from "vite-plus/test";

import { firstAutomatic } from "./bank-email";
import type { BankEmailGuide } from "./bank-email-guide";

const guide: BankEmailGuide = { at: 1000, senders: ["banesco.com"], service: "gmail", step: 6 };

const from = (sender: string | null, receivedAt = 2000) => ({ receivedAt, sender, status: "filed" }) as const;

test("proves a rule works only by an email from a sender that rule covers", () => {
    const covered = from("avisos@alertas.banesco.com");
    const others = [from("alerts@belo.app"), from("alerts@notbanesco.com"), from(null), from("a@banesco.com", 900)];

    expect(firstAutomatic(others, guide)).toBeNull();
    expect(firstAutomatic([...others, covered], guide)).toBe(covered);
});
