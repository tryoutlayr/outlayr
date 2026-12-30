import { FREE_LIMITS } from "@/lib/free-limits";
import type { PaywallTrigger } from "@/lib/paywall-trigger";

import type { PlanCounts } from "./plan-usage";

export type UsageRow = "accounts" | "budgets" | "captures" | "currencies" | "installmentApps" | "payoffPlans";

const ROW_OF_TRIGGER: Record<PaywallTrigger, UsageRow | null> = {
    accounts: "accounts",
    budgets: "budgets",
    captures: "captures",
    currencies: "currencies",
    import: null,
    installment_apps: "installmentApps",
    payoff_plans: "payoffPlans",
    people: "accounts",
    profiles: null,
    unknown: null,
};

/** The usage row a refusal came from, so the plan page marks the same cap the form named. */
export const usageRowOf = (reason: PaywallTrigger | undefined): UsageRow | null =>
    reason === undefined ? null : ROW_OF_TRIGGER[reason];

export const capOf = (trigger: PaywallTrigger): number | null => {
    const row = ROW_OF_TRIGGER[trigger];
    return row === null ? null : FREE_LIMITS[row];
};

export const countOf = (trigger: PaywallTrigger, counts: PlanCounts): number | null => {
    const row = ROW_OF_TRIGGER[trigger];
    return row === null ? null : counts[row];
};
