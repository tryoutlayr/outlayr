import { offerPrice, webPriceKey } from "@outlayr/money/pro-catalog";
import type { OfferId } from "@outlayr/money/pro-catalog";
import { describe, expect, it } from "vite-plus/test";

import { checkoutForm, upgradeOffer } from "./stripe";

const input = {
    appUserId: "user-1",
    customerId: "cus_1",
    offer: "pro_annual",
    priceId: "price_1",
    siteUrl: "https://tryoutlayr.com",
} as const;

describe(checkoutForm, () => {
    it("tags the session and the subscription, or RevenueCat cannot find the buyer on renewal", () => {
        const form = checkoutForm(input);
        expect(form).toMatchObject({
            "metadata[app_user_id]": "user-1",
            mode: "subscription",
            "subscription_data[metadata][app_user_id]": "user-1",
        });
    });

    it("returns a deep-link checkout to /pro, and tags the session and its renewals with the campaign", () => {
        const form = checkoutForm({
            ...input,
            from: "pricing",
            offer: "pro_banking_monthly",
            returnTo: "pro",
            utm_campaign: "spring",
            utm_medium: "paid_social",
            utm_source: "meta",
        });
        expect(form).toMatchObject({
            cancel_url: "https://tryoutlayr.com/pro?plan=monthly&tier=banking&from=pricing",
            "metadata[trigger]": "pricing",
            "metadata[utm_campaign]": "spring",
            "metadata[utm_medium]": "paid_social",
            "metadata[utm_source]": "meta",
            "subscription_data[metadata][trigger]": "pricing",
            "subscription_data[metadata][utm_campaign]": "spring",
            "subscription_data[metadata][utm_medium]": "paid_social",
            "subscription_data[metadata][utm_source]": "meta",
            success_url: "https://tryoutlayr.com/pro?checkout={CHECKOUT_SESSION_ID}",
        });
    });

    it("returns a Settings checkout to the Plan page, where the session is confirmed", () => {
        expect(checkoutForm({ ...input, returnTo: "plan" })).toMatchObject({
            cancel_url: "https://tryoutlayr.com/settings/plan",
            success_url: "https://tryoutlayr.com/settings/plan?checkout={CHECKOUT_SESSION_ID}",
        });
    });
});

const keyOf = (country: string, offer: OfferId) => webPriceKey(offerPrice(country, offer, "web"));
const currencyOf = (country: string, offer: OfferId) => offerPrice(country, offer, "web").currency;

describe(upgradeOffer, () => {
    it("moves Pro to Pro + Banking in the same period and currency", () => {
        expect(upgradeOffer("CA", keyOf("CA", "pro_annual"), currencyOf("CA", "pro_annual"))).toMatchObject({
            currency: "CAD",
            offer: "pro_banking_annual",
        });
        expect(upgradeOffer("MX", keyOf("MX", "pro_monthly"), currencyOf("MX", "pro_monthly"))).toStrictEqual(
            offerPrice("MX", "pro_banking_monthly", "web")
        );
    });

    it("keeps the price of the market the buyer pays in while they browse from another", () => {
        expect(upgradeOffer("US", keyOf("MX", "pro_annual"), currencyOf("MX", "pro_annual"))).toStrictEqual(
            offerPrice("MX", "pro_banking_annual", "web")
        );
        expect(upgradeOffer("US", keyOf("AR", "pro_monthly"), currencyOf("AR", "pro_monthly"))).toStrictEqual(
            offerPrice("AR", "pro_banking_monthly", "web")
        );
        expect(upgradeOffer("AR", keyOf("US", "pro_monthly"), currencyOf("US", "pro_monthly"))).toStrictEqual(
            offerPrice("US", "pro_banking_monthly", "web")
        );
    });

    it("never swaps a bank sync add-on, a lifetime plan or a plan that already has banks for a pricier one", () => {
        expect(upgradeOffer("US", "v2_banking_monthly_usd_299", "usd")).toBeNull();
        expect(upgradeOffer("US", "pro_monthly_usd_499", "usd")).toBeNull();
        expect(upgradeOffer("US", "v2_pro_lifetime_usd_7599", "usd")).toBeNull();
    });

    it("still upgrades a retired Pro price in a currency the catalog charges, and refuses any other", () => {
        expect(upgradeOffer("US", "v2_pro_monthly_usd_459", "usd")).toStrictEqual(
            offerPrice("US", "pro_banking_monthly", "web")
        );
        expect(upgradeOffer("US", "v2_pro_monthly_eur_399", "eur")?.currency).toBe("EUR");
        expect(upgradeOffer("US", "v2_pro_monthly_xxx_399", "xxx")).toBeNull();
    });
});
