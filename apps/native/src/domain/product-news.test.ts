import { describe, expect, it } from "vite-plus/test";

import {
    productNewsAskDue,
    productNewsCountryCode,
    productNewsSheetChoice,
    productNewsSignupDue,
    productNewsVisible,
} from "./product-news";
import type { ProductNewsGuardState, ProductNewsSnapshot } from "./product-news";

const guards: ProductNewsGuardState = {
    covered: false,
    freeSyncDue: false,
    lockOpen: true,
    noticeDue: false,
    onTabs: true,
    paymentAlertsOpen: false,
    updateDue: false,
};

const view: ProductNewsSnapshot = {
    available: true,
    choice: "unanswered",
    email: "alex@example.com",
    prompt: "ask",
};

describe("productNewsCountryCode", () => {
    it.each([
        { code: "US", region: "US" },
        { code: "VE", region: " ve " },
        { code: null, region: undefined },
        { code: null, region: "" },
        { code: null, region: "USA" },
        { code: null, region: "1A" },
    ])("maps $region to $code", ({ code, region }) => {
        expect(productNewsCountryCode(region)).toBe(code);
    });
});

describe("productNewsVisible", () => {
    it("hides the feature when it is unavailable or has no address", () => {
        expect(productNewsVisible(view)).toBe(true);
        expect(productNewsVisible({ ...view, available: false })).toBe(false);
        expect(productNewsVisible({ ...view, email: null })).toBe(false);
    });
});

describe("product news prompt guards", () => {
    it("asks only on the tabs with every other sheet clear", () => {
        expect(productNewsAskDue(view, guards, false)).toBe(true);
        expect(productNewsAskDue(view, guards, true)).toBe(false);
        expect(productNewsAskDue({ ...view, prompt: "signup" }, guards, false)).toBe(false);
        expect(productNewsAskDue({ ...view, prompt: null }, guards, false)).toBe(false);
        expect(productNewsAskDue({ ...view, available: false }, guards, false)).toBe(false);
        expect(productNewsAskDue({ ...view, email: null }, guards, false)).toBe(false);
    });

    it("yields to an update, policy notice, free sync sheet, payment alerts, cover, lock or another tab", () => {
        const blocked = [
            { covered: true },
            { freeSyncDue: true },
            { lockOpen: false },
            { noticeDue: true },
            { onTabs: false },
            { paymentAlertsOpen: true },
            { updateDue: true },
        ];
        for (const patch of blocked) {
            expect(productNewsAskDue(view, { ...guards, ...patch }, false)).toBe(false);
            expect(productNewsSignupDue({ ...view, prompt: "signup" }, { ...guards, ...patch })).toBe(false);
        }
    });

    it("shows the account-ready step for a new account and never for the ask prompt", () => {
        expect(productNewsSignupDue({ ...view, prompt: "signup" }, guards)).toBe(true);
        expect(productNewsSignupDue(view, guards)).toBe(false);
    });
});

describe("productNewsSheetChoice", () => {
    it("treats dismissing or tapping No thanks as no, never yes", () => {
        expect(productNewsSheetChoice("dismiss")).toBe("no");
        expect(productNewsSheetChoice("no")).toBe("no");
        expect(productNewsSheetChoice("yes")).toBe("yes");
    });
});
