import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import { CampaignTags } from "./checkout";

const decode = Schema.decodeUnknownSync(CampaignTags);

describe("CampaignTags", () => {
    it("keeps a numeric ad ID the router parsed as a number", () => {
        expect(decode({ utm_content: 120_210_000_000, utm_source: " meta " })).toStrictEqual({
            utm_content: "120210000000",
            utm_source: "meta",
        });
    });

    it("drops a malformed tag without failing the rest", () => {
        expect(
            decode({
                utm_campaign: "spring",
                utm_content: { a: 1 },
                utm_medium: " paid_social ",
                utm_source: "",
                utm_term: "x".repeat(101),
            })
        ).toStrictEqual({
            utm_campaign: "spring",
            utm_content: undefined,
            utm_medium: "paid_social",
            utm_source: undefined,
            utm_term: undefined,
        });
    });
});
