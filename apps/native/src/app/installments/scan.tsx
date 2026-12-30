import { useLocalSearchParams } from "expo-router";

import { InstallmentScanScreen } from "@/screens/installments/scan";
import { oriSeed } from "@/state/entry-params";

export default function InstallmentScanRoute() {
    const { accountId, photo, ...params } = useLocalSearchParams<{
        accountId?: string;
        oriChange?: string;
        oriThread?: string;
        photo?: string;
    }>();

    return <InstallmentScanScreen accountId={accountId} ori={oriSeed(params)} photo={photo} />;
}
