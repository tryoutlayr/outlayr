import { describe, expect, it } from "vite-plus/test";

import { NO_PLANS } from "@/domain/pro-plans";
import type { Plan, Plans } from "@/domain/pro-plans";

import { defaultSelection, entryModeOf, leadsWithBanking, paywallModeOf, saleStateOf, tiersOf } from "./sale-state";

// SAFETY: these tests only count plans per tier.
const PLAN = {} as Plan;
const ALL: Plans = { pro: [PLAN], pro_banking: [PLAN] };
const FREE = { banking: false, held: null, isPro: false, plans: ALL, sameStore: true };

describe("paywallModeOf", () => {
    it("keeps a lifetime owner on their plan, not another Pro", () => {
        const held = { period: "lifetime", tier: "pro" } as const;

        expect(paywallModeOf({ ...FREE, held, isPro: true })).toBe("pro");
    });

    it("moves a Pro subscriber to Pro + Banking only where it is sold", () => {
        const held = { period: "annual", tier: "pro" } as const;

        expect(paywallModeOf({ ...FREE, held, isPro: true })).toBe("upgrade");
        expect(paywallModeOf({ ...FREE, held, isPro: true, plans: { ...ALL, pro_banking: [] } })).toBe("pro");
    });

    it("never offers a switch the subscription's own store cannot make", () => {
        const held = { period: "annual", tier: "pro" } as const;

        expect(paywallModeOf({ ...FREE, held, isPro: true, sameStore: false })).toBe("pro");
        expect(paywallModeOf({ ...FREE, held: { ...held, period: "lifetime" }, isPro: true, sameStore: false })).toBe(
            "pro"
        );
    });

    it("keeps a Pro subscriber on the loading upgrade, not You have Pro, while plans load", () => {
        const mode = paywallModeOf({ ...FREE, held: { period: "annual", tier: "pro" }, isPro: true, plans: null });

        expect(mode).toBe("upgrade");
        expect(saleStateOf({ failed: false, mode, noCloud: false, plans: null })).toBe("loading");
    });

    it("sells nothing to someone who already has bank sync or a plan outside the catalog", () => {
        const held = { period: "lifetime", tier: "pro" } as const;

        expect(paywallModeOf({ ...FREE, banking: true, held, isPro: true })).toBe("pro");
        expect(paywallModeOf({ ...FREE, isPro: true })).toBe("pro");
    });
});

describe("entryModeOf", () => {
    it("lands a Pro owner on their plan, not on a sale", () => {
        expect(entryModeOf("upgrade", true, false)).toBe("pro");
        expect(entryModeOf("buy", true, false)).toBe("pro");
    });

    it("shows the offer once it is open, or when a bank feature opened it", () => {
        expect(entryModeOf("upgrade", true, true)).toBe("upgrade");
        expect(entryModeOf("buy", true, true)).toBe("buy");
    });
});

describe("tiersOf", () => {
    it("hides Pro + Banking where the store does not sell it", () => {
        expect(tiersOf("buy", { ...NO_PLANS, pro: [PLAN] })).toStrictEqual(["pro"]);
        expect(tiersOf("buy", ALL)).toStrictEqual(["pro", "pro_banking"]);
    });
});

describe("saleStateOf", () => {
    it("counts only what an upgrade can buy", () => {
        const plans = { ...NO_PLANS, pro: [PLAN] };

        expect(saleStateOf({ failed: false, mode: "upgrade", noCloud: false, plans })).toBe("no_plans");
        expect(saleStateOf({ failed: false, mode: "buy", noCloud: false, plans })).toBe("ready");
    });
});

describe("leadsWithBanking", () => {
    it("never starts someone at an accounts limit on the plan that costs twice as much", () => {
        expect(leadsWithBanking("accounts", true)).toBe(false);
        expect(leadsWithBanking("settings", true)).toBe(true);
        expect(leadsWithBanking("banks", false)).toBe(true);
    });
});

describe("defaultSelection", () => {
    // SAFETY: the selection reads only these fields.
    const planOf = (period: Plan["period"], days: number | null) =>
        ({ period, trial: days === null ? null : { days, option: null } }) as Plan;
    const plans: Plans = {
        pro: [planOf("annual", 7), planOf("monthly", null)],
        pro_banking: [planOf("annual", 14), planOf("monthly", null)],
    };
    const buy = { leadsBanking: false, mode: "buy", plans, preferredPeriod: "annual" } as const;

    it("starts a new buyer on yearly, and on Pro + Banking only where bank sync leads", () => {
        expect(defaultSelection(buy)).toStrictEqual({ period: "annual", tier: "pro", trialDays: 7 });
        expect(defaultSelection({ ...buy, leadsBanking: true })).toStrictEqual({
            period: "annual",
            tier: "pro_banking",
            trialDays: 14,
        });
    });

    it("reports what is really selected when the preferred plan is not sold", () => {
        const proMonthly: Plans = { pro: [planOf("monthly", null)], pro_banking: [] };

        expect(defaultSelection({ ...buy, leadsBanking: true, plans: proMonthly })).toStrictEqual({
            period: "monthly",
            tier: "pro",
            trialDays: null,
        });
    });

    it("promises no trial to a subscriber switching plans", () => {
        expect(defaultSelection({ ...buy, mode: "upgrade" })).toStrictEqual({
            period: "annual",
            tier: "pro_banking",
            trialDays: null,
        });
    });

    it("names the coming selection while plans load, and nothing on the status page", () => {
        expect(defaultSelection({ ...buy, leadsBanking: true, plans: null })).toStrictEqual({
            period: "annual",
            tier: "pro_banking",
            trialDays: null,
        });
        expect(defaultSelection({ ...buy, mode: "pro" })).toStrictEqual({ period: null, tier: null, trialDays: null });
    });
});
