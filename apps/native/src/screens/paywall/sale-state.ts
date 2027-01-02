import type { HeldPlan, Period, SoldTier } from "@outlayr/money/pro-catalog";

import { LIMIT_TRIGGERS } from "@/domain/paywall-limit";
import type { PaywallTrigger } from "@/domain/paywall-trigger";
import type { Plan, Plans } from "@/domain/pro-plans";

// upgrade moves a Pro subscription without bank sync to Pro + Banking.
export type PaywallMode = "buy" | "pro" | "upgrade";

interface ModeInput {
    banking: boolean;
    held: HeldPlan | null;
    isPro: boolean;
    plans: Plans | null;
    /** The subscription was bought on the store this device buys from. */
    sameStore: boolean;
}

export function paywallModeOf({ banking, held, isPro, plans, sameStore }: ModeInput): PaywallMode {
    if (!isPro) {
        return "buy";
    }
    if (banking || held?.tier !== "pro") {
        return "pro";
    }
    // A lifetime owner has nothing left to sell, and another store cannot replace the subscription.
    if (held.period === "lifetime" || !sameStore) {
        return "pro";
    }
    return plans === null || plans.pro_banking.length > 0 ? "upgrade" : "pro";
}

/** A Pro owner lands on their plan statement unless they came for, or asked for, the offer. */
export function entryModeOf(offer: PaywallMode, isPro: boolean, offerOpen: boolean): PaywallMode {
    return isPro && !offerOpen ? "pro" : offer;
}

/** The tiers each mode shows as tiles, in order. */
export function tiersOf(mode: PaywallMode, plans: Plans | null): SoldTier[] {
    if (mode === "upgrade") {
        return ["pro", "pro_banking"];
    }
    if (mode === "pro" || plans === null) {
        return [];
    }
    return (["pro", "pro_banking"] as const).filter((tier) => plans[tier].length > 0);
}

/** The tiers a mode can actually charge for. */
export const buyableTiers = (mode: PaywallMode, plans: Plans | null): SoldTier[] =>
    tiersOf(mode, plans).filter(
        (tier) => (plans?.[tier].length ?? 0) > 0 && (mode !== "upgrade" || tier === "pro_banking")
    );

/** Bank sync leads where banks link, except at a limit: plain Pro already lifts it for half the price. */
export const leadsWithBanking = (trigger: typeof PaywallTrigger.Type, bankRegion: boolean): boolean =>
    trigger === "banks" || (bankRegion && !LIMIT_TRIGGERS.has(trigger));

// By tier and period, not list position: a guest made at checkout reloads the plans,
// and a cancelled sheet keeps the pick.
export function pickTier(pick: SoldTier | null, buyable: readonly SoldTier[], leadsBanking: boolean): SoldTier | null {
    if (pick !== null && buyable.includes(pick)) {
        return pick;
    }
    const preferred = leadsBanking ? "pro_banking" : "pro";
    return buyable.includes(preferred) ? preferred : (buyable[0] ?? null);
}

export function pickPeriod(pick: Period | null, choices: readonly Plan[], preferred: Period): Period | null {
    if (pick !== null && choices.some((choice) => choice.period === pick)) {
        return pick;
    }
    return (choices.find((choice) => choice.period === preferred) ?? choices[0])?.period ?? null;
}

interface DefaultInput {
    leadsBanking: boolean;
    mode: PaywallMode;
    plans: Plans | null;
    preferredPeriod: Period;
}

/** What the paywall selects before any tap; while plans load, what it will select if they are all sold. */
export function defaultSelection({ leadsBanking, mode, plans, preferredPeriod }: DefaultInput) {
    if (mode === "pro") {
        return { period: null, tier: null, trialDays: null };
    }
    if (plans === null) {
        const tier: SoldTier = mode === "upgrade" || leadsBanking ? "pro_banking" : "pro";
        return { period: preferredPeriod, tier, trialDays: null };
    }
    const tier = pickTier(null, buyableTiers(mode, plans), leadsBanking);
    const choices = tier === null ? [] : plans[tier];
    const period = pickPeriod(null, choices, preferredPeriod);
    const plan = choices.find((choice) => choice.period === period);
    // Only a new purchase carries a trial.
    return { period, tier, trialDays: mode === "buy" ? (plan?.trial?.days ?? null) : null };
}

interface SaleInput {
    failed: boolean;
    mode: PaywallMode;
    noCloud: boolean;
    plans: Plans | null;
}

export function saleStateOf({ failed, mode, noCloud, plans }: SaleInput) {
    if (mode === "pro") {
        return "pro";
    }
    if (noCloud) {
        return "no_cloud";
    }
    if (failed) {
        return "plans_failed";
    }
    if (plans === null) {
        return "loading";
    }
    return buyableTiers(mode, plans).length === 0 ? "no_plans" : "ready";
}
