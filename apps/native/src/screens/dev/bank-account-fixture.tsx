import { useLocalSearchParams } from "expo-router";

import { useNow } from "@/data/use-now";
import { AccountDetail, LinkedAccounts } from "@/screens/settings/bank-sheets";

import { bankAccounts, isBankState } from "./bank-fixtures";

/**
 * One bank account's sheet, or the one after a link, on their real chrome:
 * `?show=<working|relink|ended|linked|gone>`. `gone` is a sheet that was open when the plan ended.
 */
export default function BankAccountFixture() {
    const { show } = useLocalSearchParams<{ show?: string }>();
    const accounts = bankAccounts(isBankState(show) ? show : "working", useNow());
    return show === "linked" ? (
        <LinkedAccounts accounts={accounts} />
    ) : (
        <AccountDetail account={accounts[0]} gone={show === "gone"} />
    );
}
