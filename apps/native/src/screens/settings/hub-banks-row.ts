import { useRouter } from "expo-router";

import { useBankConnectEntry } from "@/hooks/use-bank-connect-entry";
import { useBankEntry } from "@/hooks/use-bank-overview";
import { useTranslation } from "@/i18n/context";

import type { HubAutologRow } from "./hub-autolog-rows";

export function useBanksRow(): HubAutologRow | null {
    const router = useRouter();
    const t = useTranslation();
    const banks = useBankEntry();
    // With a bank linked, the row manages banks instead of offering the first one.
    const offersBank = banks.shown && banks.accounts === 0;
    const trackBankClick = useBankConnectEntry("settings_integrations", offersBank);
    if (!banks.shown) {
        return null;
    }
    return {
        key: "banks",
        on: banks.accounts > 0,
        props: {
            icon: "Landmark",
            onPress: () => {
                if (offersBank) {
                    trackBankClick(false);
                }
                router.push("/settings/integrations/banks");
            },
            title: t("nav.settings.banks"),
            value: banks.accounts > 0 ? String(banks.accounts) : undefined,
            valueTone: banks.accounts > 0 ? "positive" : undefined,
        },
    };
}
