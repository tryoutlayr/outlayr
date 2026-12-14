import { expect, it, vi } from "vite-plus/test";

import { followSession, track } from "./launch-analytics";

const capture = vi.hoisted(() => vi.fn());

vi.mock("@outlayr/shared/analytics", () => ({
    analyticsStarted: Promise.resolve(),
    captureConsented: capture,
    identify: vi.fn(),
    resetIdentity: vi.fn(),
}));

it("strips ledger fields from a saved entry without stripping checkout attribution", async () => {
    followSession("account");
    const entry = { mode: "create", source: "form", transaction_type: "expense" } as const;
    const properties = {
        ...entry,
        amount: 1200,
        merchant: "Private",
        has_people: true,
        $set: { email: "private@example.com" },
    };
    const purchase = { plan: "annual", tier: "pro", utm_campaign: "launch", utm_source: "site" } as const;
    track({ event: "transaction_saved", properties });
    track({ event: "purchase_started", properties: purchase });
    await Promise.resolve();
    expect(capture).toHaveBeenCalledWith("transaction_saved", entry);
    expect(capture).toHaveBeenCalledWith("purchase_started", purchase);
});
