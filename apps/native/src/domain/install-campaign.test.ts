import { describe, expect, it } from "vite-plus/test";

import { installCampaign } from "./install-campaign";

describe("installCampaign", () => {
    it("keeps the campaign tags the site put in the Play referrer, decoded", () => {
        expect(
            installCampaign("utm_source=meta&utm_campaign=web_pro_ve&utm_content=ve+frase%2Fv2&gclid=abc&ref=x")
        ).toStrictEqual({
            install_utm_campaign: "web_pro_ve",
            install_utm_content: "ve frase/v2",
            install_utm_source: "meta",
        });
    });

    it("sends nothing for a referrer without tags or with a broken one", () => {
        expect(installCampaign("")).toBeNull();
        expect(installCampaign("gclid=abc")).toBeNull();
        expect(installCampaign("utm_source=google-play&utm_medium=organic")).toBeNull();
        expect(installCampaign("utm_source=(not%20set)&utm_medium=(not%20set)")).toBeNull();
        expect(installCampaign("utm_source=%E0%A4%A")).toBeNull();
        expect(installCampaign(`utm_source=${"x".repeat(101)}`)).toBeNull();
    });
});
