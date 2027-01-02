import { isPerson } from "@outlayr/money/account-kind";
import { FREE_ACCOUNTS, FREE_CURRENCIES, FREE_FILLED_PER_MONTH, freeLimitUsage } from "@outlayr/money/free-limits";
import { isInstallmentAppAccount } from "@outlayr/money/institution-map";

import type { Account } from "@/data/accounts-core";

import type { PaywallTrigger } from "./paywall-trigger";

export interface LimitAccount {
    readonly currency: string;
    readonly customColor?: string | null;
    readonly emoji?: string | null;
    readonly icon?: string | null;
    readonly id?: string;
    readonly imageColor?: string | null;
    readonly imageUri?: string | null;
    readonly kind?: string | null;
    readonly name: string;
}

export interface LimitCurrencyRow<A extends LimitAccount> {
    readonly accounts: readonly A[];
    readonly code: string;
}

export type LimitOffer<A extends LimitAccount = Account> =
    | {
          readonly heading: "another" | "fifth" | "person";
          readonly kind: "accounts";
          readonly limit: number;
          readonly mixed: boolean;
          readonly more: number;
          readonly over: boolean;
          readonly rows: readonly A[];
          readonly used: number;
      }
    | {
          readonly heading: "another" | "third";
          readonly kind: "currencies";
          readonly limit: number;
          readonly more: number;
          readonly over: boolean;
          readonly rows: readonly LimitCurrencyRow<A>[];
          readonly used: number;
      }
    | {
          readonly kind: "captures";
          readonly limit: number;
          readonly reset: Date | null;
      };

export interface LimitOfferInput<A extends LimitAccount> {
    readonly accounts: readonly A[];
    readonly capturesUsed: number;
    readonly locked: boolean;
    readonly reset: Date | null;
    readonly trigger: typeof PaywallTrigger.Type;
}

const ACCOUNT_TRIGGERS: ReadonlySet<typeof PaywallTrigger.Type> = new Set(["accounts", "people", "regular_accounts"]);

/** The limits with a screen of their own. Plain Pro lifts every one of them. */
export const LIMIT_TRIGGERS: ReadonlySet<typeof PaywallTrigger.Type> = new Set([
    ...ACCOUNT_TRIGGERS,
    "captures",
    "currencies",
]);

const countsTowardCurrency = (account: LimitAccount) => !isPerson(account) && !isInstallmentAppAccount(account);

function accountHeadingOf<A extends LimitAccount>(
    trigger: typeof PaywallTrigger.Type,
    accounts: readonly A[]
): "another" | "fifth" | "person" {
    if (trigger === "people") {
        return "person";
    }
    const onlyPlainAccounts =
        accounts.length === FREE_ACCOUNTS &&
        !accounts.some((account) => isPerson(account) || isInstallmentAppAccount(account));
    return onlyPlainAccounts ? "fifth" : "another";
}

export function limitOfferOf<A extends LimitAccount>({
    accounts,
    capturesUsed,
    locked,
    reset,
    trigger,
}: LimitOfferInput<A>): LimitOffer<A> | null {
    if (!locked) {
        return null;
    }
    if (ACCOUNT_TRIGGERS.has(trigger)) {
        const used = freeLimitUsage(accounts).accounts;
        if (used < FREE_ACCOUNTS) {
            return null;
        }
        const counted = accounts.filter((account) => !isInstallmentAppAccount(account));
        const rows = counted.slice(0, FREE_ACCOUNTS);
        return {
            heading: accountHeadingOf(trigger, accounts),
            kind: "accounts",
            limit: FREE_ACCOUNTS,
            mixed: counted.some(isPerson),
            more: used - rows.length,
            over: used > FREE_ACCOUNTS,
            rows,
            used,
        };
    }
    if (trigger === "currencies") {
        const used = freeLimitUsage(accounts).currencies;
        if (used < FREE_CURRENCIES) {
            return null;
        }
        const byCurrency = new Map<string, A[]>();
        for (const account of accounts) {
            if (!countsTowardCurrency(account)) {
                continue;
            }
            const bucket = byCurrency.get(account.currency);
            if (bucket === undefined) {
                byCurrency.set(account.currency, [account]);
            } else {
                bucket.push(account);
            }
        }
        const rows = [...byCurrency].slice(0, FREE_ACCOUNTS).map(([code, group]) => ({ accounts: group, code }));
        return {
            heading: used === FREE_CURRENCIES ? "third" : "another",
            kind: "currencies",
            limit: FREE_CURRENCIES,
            more: used - rows.length,
            over: used > FREE_CURRENCIES,
            rows,
            used,
        };
    }
    if (trigger === "captures") {
        return capturesUsed >= FREE_FILLED_PER_MONTH ? { kind: "captures", limit: FREE_FILLED_PER_MONTH, reset } : null;
    }
    return null;
}
