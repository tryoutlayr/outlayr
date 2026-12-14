import { APP_STORE_URL } from "@outlayr/shared/urls";
import { expect, it } from "vite-plus/test";

import { campaignParams } from "./campaign";
import { downloadTarget } from "./download";

const TIKTOK_IPHONE =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 musical_ly_37.5.0 BytedanceWebview/d8a21c6";
const TIKTOK_ANDROID =
    "Mozilla/5.0 (Linux; Android 14; SM-A546E Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.6723.107 Mobile Safari/537.36 trill_370504 BytedanceWebview/d8a21c6";
const DESKTOP =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const ad = new URLSearchParams({ fbclid: "x1", utm_campaign: "boost-factura", utm_source: "tiktok" });

it("sends an iPhone to the App Store with the campaign as Apple's ct", () => {
    const url = new URL(downloadTarget(TIKTOK_IPHONE, ad, "/es"));
    expect(`${url.origin}${url.pathname}`).toBe(APP_STORE_URL);
    expect(Object.fromEntries(url.searchParams)).toEqual({ ct: "boost-factura", mt: "8", pt: "127956703" });
});

it("prefers the ad name over the campaign and keeps ct within Apple's 40 characters", () => {
    const meta = new URLSearchParams({ utm_campaign: "VE_LANZ_2612", utm_content: `VE_A1_${"x".repeat(60)}` });
    const ct = new URL(downloadTarget(TIKTOK_IPHONE, meta, "/es")).searchParams.get("ct");
    expect(ct).toBe(`VE_A1_${"x".repeat(34)}`);
});

it("sends an iPhone without a campaign to the bare App Store link", () => {
    expect(downloadTarget(TIKTOK_IPHONE, new URLSearchParams({ utm_source: "site" }), "/es")).toBe(APP_STORE_URL);
});

it("sends Android to Play with only the utm pairs in the referrer", () => {
    const url = new URL(downloadTarget(TIKTOK_ANDROID, ad, "/es"));
    expect(url.searchParams.get("id")).toBe("com.tryoutlayr.app");
    expect(Object.fromEntries(new URLSearchParams(url.searchParams.get("referrer") ?? ""))).toEqual({
        utm_campaign: "boost-factura",
        utm_source: "tiktok",
    });
});

it("sends anything else to the homepage's store badges with its query intact", () => {
    expect(downloadTarget(DESKTOP, ad, "/es")).toBe(`/es?${ad.toString()}#get-app`);
    expect(downloadTarget(DESKTOP, new URLSearchParams(), "/")).toBe("/#get-app");
});

it("keeps only bounded, trimmed campaign tags and adds utm_medium to Play's referrer", () => {
    const search = new URLSearchParams({
        fbclid: "x1",
        utm_campaign: " spring ",
        utm_content: "x".repeat(101),
        utm_extra: "leak",
        utm_medium: "paid_social",
        utm_source: "",
    });
    expect(Object.fromEntries(campaignParams(search))).toEqual({ utm_campaign: "spring", utm_medium: "paid_social" });
    const url = new URL(downloadTarget(TIKTOK_ANDROID, search, "/es"));
    expect(Object.fromEntries(new URLSearchParams(url.searchParams.get("referrer") ?? ""))).toEqual({
        utm_campaign: "spring",
        utm_medium: "paid_social",
    });
});
