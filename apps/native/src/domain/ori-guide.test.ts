import { GUIDE_TOPICS } from "@outlayr/backend/confect/lib/voiceDraft";
import { describe, expect, it } from "vite-plus/test";

import { SUPPORTED_LANGUAGES } from "@/i18n/languages";
import { translateIn } from "@/i18n/runtime";

import { readGuide, stepParts } from "./ori-guide";
import type { GuideContext } from "./ori-guide";

const HERE: GuideContext = {
    accounts: [],
    android: false,
    bankAlerts: false,
    banks: false,
    canExchange: false,
    plan: "free",
};
const TWO = ["Banesco", "Zinli"].map((name) => ({ currency: "USD", id: name, name }));
const ELSEWHERE: GuideContext = {
    accounts: TWO,
    android: true,
    bankAlerts: true,
    banks: true,
    canExchange: true,
    plan: "pro",
};

describe("guides", () => {
    it("fills every label into its step, in every language", () => {
        for (const language of SUPPORTED_LANGUAGES) {
            const texts = [HERE, ELSEWHERE].flatMap((context) =>
                GUIDE_TOPICS.flatMap((topic) => {
                    const answer = readGuide({ screen: null, topic }, context);
                    return answer?.kind === "steps"
                        ? answer.guide.steps.flatMap((step) =>
                              stepParts(step, (key, params) => translateIn(language, key, params))
                          )
                        : [{ bold: false, text: `{${topic}}` }];
                })
            );
            expect(texts.filter(({ text }) => /[{}*]/u.test(text))).toStrictEqual([]);
        }
    });

    it("takes a topic from a newer server to the closest screen instead of failing", () => {
        // SAFETY: what a newer server sends is not in this build's types.
        const topic = "teleport" as "account";
        expect(readGuide({ screen: "deleted", topic }, HERE)).toStrictEqual({
            href: "/settings/deleted",
            kind: "closest",
        });
        expect(readGuide({ screen: null, topic }, HERE)).toBeNull();
    });
});
