import { FREE_ACCOUNTS, FREE_CURRENCIES, FREE_FILLED_PER_MONTH, FREE_INSTALLMENT_APPS } from "@/domain/pro-limits";

export type AlsoRow = "accounts" | "autolog" | "currencies" | "installments";

export const FREE_COUNT = {
    accounts: FREE_ACCOUNTS,
    autolog: FREE_FILLED_PER_MONTH,
    currencies: FREE_CURRENCIES,
    installments: FREE_INSTALLMENT_APPS,
} as const satisfies Record<AlsoRow, number>;

export const UNLIMITED = "\u221E";
