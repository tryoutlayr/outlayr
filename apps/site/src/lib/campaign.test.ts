import { expect, it } from "vite-plus/test";

import { campaignParams, campaignUrl } from "./campaign";

const current = new URL(
    "https://tryoutlayr.com/es/countries/venezuela?utm_source=tiktok&utm_medium=paid_social&secret=1"
);
const campaign = campaignParams(current.searchParams);

function tagged(href: string, data: DOMStringMap = {}) {
    return campaignUrl(new URL(href, current), current.origin, campaign, data);
}

it("carries the ad campaign through localized pricing and replaces the default download source", () => {
    for (const href of ["/pricing", "/es/pricing?ref=x", "/pt/download", "/#pricing"]) {
        const url = new URL(tagged(href) ?? "");
        expect(url.searchParams.get("utm_source")).toBe("tiktok");
        expect(url.searchParams.has("secret")).toBe(false);
    }
    const link = tagged("/download?utm_source=site&utm_medium=cta", { getApp: "hero" });
    expect(link).toBe("https://tryoutlayr.com/download?utm_medium=paid_social&utm_source=tiktok");
});

it("leaves unrelated paths and foreign links alone even if marked as checkout links", () => {
    expect(tagged("https://example.com/pricing", { webCheckout: "" })).toBeNull();
    expect(tagged("/es/guides/budget-planner")).toBeNull();
    expect(tagged("https://app.tryoutlayr.com/pro")).toBeNull();
});

it("keeps the checkout's own parameters when tagging web checkout", () => {
    const href = tagged("https://app.tryoutlayr.com/pro?plan=annual&from=pricing", { webCheckout: "" });
    expect(Object.fromEntries(new URL(href ?? "").searchParams)).toEqual({
        from: "pricing",
        plan: "annual",
        utm_medium: "paid_social",
        utm_source: "tiktok",
    });
});
