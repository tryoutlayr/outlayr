import type { Href } from "expo-router";

import type { OpenScreen } from "@/lib/cloud-ai";

import { BALANCES_ACCOUNTS, BALANCES_CATEGORIES } from "./balances";
import { paywallHref } from "./paywall-trigger";
import { uniqueMatch } from "./voice-entry";

const HREF = {
    account: BALANCES_ACCOUNTS,
    accounts: BALANCES_ACCOUNTS,
    banks: "/settings/integrations/banks",
    budgets: BALANCES_CATEGORIES,
    calculator: "/calculator",
    categories: "/settings/categories",
    debts: "/debts",
    deleted: "/settings/deleted",
    erase: "/settings/erase",
    exchange: { params: { exchange: "1" }, pathname: "/transactions/transfers/create" },
    export: "/settings/export",
    goals: "/goals",
    import: "/import",
    insights: "/insights",
    installments: "/installments",
    invite: "/settings/invite",
    newInstallments: "/installments/new",
    notifications: "/settings/notifications",
    plan: paywallHref("settings"),
    profile: "/settings/account",
    recap: "/recap",
    restore: "/settings/restore",
    search: "/search",
    settings: "/settings",
    sync: "/settings/sync",
    upcoming: "/settings/upcoming",
} as const satisfies Record<OpenScreen["screen"], Href>;

/** Null for a screen a newer server knows and this build does not. */
export function openHref(
    { accountName, screen }: OpenScreen,
    accounts: readonly { id: string; name: string }[]
): Href | null {
    const account = uniqueMatch(accounts, accountName, ({ name }) => name, { loose: true });
    if (screen === "account" && account !== null) {
        return { params: { accountId: account.id }, pathname: "/accounts/[accountId]" };
    }
    return screen in HREF ? HREF[screen] : null;
}
