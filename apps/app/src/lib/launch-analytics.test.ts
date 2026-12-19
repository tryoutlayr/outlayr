// @vitest-environment jsdom
import { expect, it, vi } from "vite-plus/test";

import { followSession, track } from "./launch-analytics";
import { bindSale, finishSale, purchaseSale, startSale } from "./purchase-analytics";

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
    const purchase = { ...purchaseSale("pro_annual", "US", "pro_page"), utm_campaign: "launch", utm_source: "site" };
    track({ event: "transaction_saved", properties });
    track({ event: "purchase_started", properties: purchase });
    await Promise.resolve();
    expect(capture).toHaveBeenCalledWith("transaction_saved", entry);
    expect(capture).toHaveBeenCalledWith("purchase_started", purchase);
});

it("finishes a Stripe sale once with the price it started at, so a reloaded confirmation adds no purchase", async () => {
    followSession("account");
    capture.mockClear();
    const sale = purchaseSale("pro_banking_monthly", "CA", "settings");
    startSale(sale);

    finishSale("pro");
    finishSale("pro");
    await Promise.resolve();

    const finished = capture.mock.calls.filter(([event]) => event === "purchase_finished");
    expect(finished).toStrictEqual([["purchase_finished", { ...sale, outcome: "pro" }]]);
    expect(sale).toMatchObject({ currency: "CAD", period: "monthly", tier: "pro_banking", trial_days: 0 });
});

it("ignores the return from an abandoned checkout, so it cannot finish the sale a newer checkout started", async () => {
    followSession("account");
    capture.mockClear();
    const sale = purchaseSale("pro_annual", "US", "settings");
    startSale(sale);
    bindSale("https://checkout.stripe.com/c/pay/cs_test_newer#fidkdWxOYHwnPyd1blpxYHZxWjA0");

    finishSale("pro", "cs_test_older");
    finishSale("pro", "cs_test_newer");
    await Promise.resolve();

    const finished = capture.mock.calls.filter(([event]) => event === "purchase_finished");
    expect(finished).toStrictEqual([["purchase_finished", { ...sale, outcome: "pro" }]]);
});
