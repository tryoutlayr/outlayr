import { toAccountKind } from "@outlayr/money/account-kind";

import { useDatabase } from "@/contexts/local-data-context";
import { useBankAccounts } from "@/data/accounts";
import { useRegionCode } from "@/hooks/use-region-code";

// The copy speaks of dollars and bolívares, so only people who hold both, or live in Venezuela, see it.
export function useCanExchange(): boolean {
    const regionCode = useRegionCode();
    const accounts = useBankAccounts(useDatabase()).filter((account) => toAccountKind(account.kind) !== "liability");
    const hasUsd = accounts.some((account) => account.currency === "USD");
    const hasBolivares = accounts.some((account) => account.currency === "VES");
    return regionCode === "VE" || (hasUsd && hasBolivares);
}
