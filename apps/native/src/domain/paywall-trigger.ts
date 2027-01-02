import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

export const PaywallTrigger = Schema.Literals([
    "accounts",
    "app_icon",
    "autolog",
    "bank_emails",
    "banks",
    "budgets",
    "captures",
    "currencies",
    "first_entry",
    "first_week",
    "free_plan",
    "import",
    "installment_apps",
    "mercado_pago",
    "monthly_recap",
    "new_year_2027",
    "onboarding",
    "payoff_plans",
    "people",
    "profiles",
    "regular_accounts",
    "settings",
    "unknown",
    "usage",
    "webhooks",
]);

const readTrigger = Schema.decodeUnknownOption(PaywallTrigger);

export function paywallTriggerOf(param: string | string[] | undefined): typeof PaywallTrigger.Type {
    return Option.getOrElse(readTrigger(param), () => "unknown");
}

export function paywallHref(trigger: typeof PaywallTrigger.Type) {
    return { params: { trigger }, pathname: "/paywall" } as const;
}
