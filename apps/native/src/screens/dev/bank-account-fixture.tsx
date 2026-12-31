import { useLocalSearchParams } from "expo-router";

import { useNow } from "@/data/use-now";
import { AccountDetail } from "@/screens/settings/bank-sheets";

import { bankAccounts, isBankState } from "./bank-fixtures";

/** One bank account's sheet, on the sheet chrome it really has: `?show=<working|relink|ended>`. */
export default function BankAccountFixture() {
    const { show } = useLocalSearchParams<{ show?: string }>();
    const [account] = bankAccounts(isBankState(show) ? show : "working", useNow());
    return <AccountDetail account={account} />;
}
