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

/** Ori waits for a request here: listening spends a capture, and this button is tapped by mistake too. */
export const ORI_FROM_ADD = { params: { from: "add" }, pathname: "/transactions/voice" } as const satisfies Href;

/** Ori leaves the button that opened her, which a screen sliding up would hide. */
export const isOriFromAdd = (params: Readonly<{ from?: string }> | undefined) =>
    params?.from === ORI_FROM_ADD.params.from;

/** Null for a screen a newer server knows and this build does not. */
export function openHref(
    { accountName, given, screen }: OpenScreen,
    accounts: readonly { currency: string; id: string; name: string }[]
): Href | null {
    const account = uniqueMatch(accounts, accountName, ({ name }) => name, { loose: true });
    if (screen === "account" && account !== null) {
        return { params: { accountId: account.id }, pathname: "/accounts/[accountId]" };
    }
    if (screen === "exchange" && given !== undefined) {
        const { params, pathname } = HREF.exchange;
        const { amount, currency } = given;
        // The form takes bolívares as what arrives unless it is told which account they left.
        const from = accounts.find((candidate) => candidate.currency === currency);
        return {
            params: {
                ...params,
                amount: String(amount),
                currency,
                ...(from !== undefined && { fromAccountId: from.id }),
            },
            pathname,
        };
    }
    return screen in HREF ? HREF[screen] : null;
}
