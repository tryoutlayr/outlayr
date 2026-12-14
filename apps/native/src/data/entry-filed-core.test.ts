import { expect, test, vi } from "vite-plus/test";

import { captureEntrySaved } from "./entry-filed-core";

const capture = vi.hoisted(() => vi.fn());

vi.mock("@/lib/posthog", () => ({ posthog: { capture } }));
vi.mock("./card-fees-core", () => ({ suggestedCardFee: vi.fn() }));

test("sends only approved entry traits when a spread object carries financial data", () => {
    const traits = { has_people: false, has_split: true, is_subscription: false };
    const inApp = { ...traits, accountId: "private", amount: 1200, memo: "private", receipt: { items: ["private"] } };
    captureEntrySaved({ income: true, inApp, mode: "edit", source: "scan" });
    expect(capture).toHaveBeenCalledWith("transaction_saved", {
        ...traits,
        mode: "edit",
        source: "scan",
        transaction_type: "income",
    });
});
