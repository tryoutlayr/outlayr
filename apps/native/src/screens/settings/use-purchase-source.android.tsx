import { ConnectionLogo } from "@/components/settings/connection-logo";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { useNow } from "@/data/use-now";
import { useWalletState } from "@/data/use-wallet-state";
import { useLanguage, useTranslation } from "@/i18n/context";
import { usePurchaseListener } from "@/lib/use-purchase-listener";
import { usePageRouter } from "@/navigation/page-router";

import { momentInWords } from "./connections";
import type { usePurchaseSource as useIosPurchaseSource } from "./use-purchase-source";

/** The notifications of Google Wallet and of the bank apps the user picked. */
export const usePurchaseSource: typeof useIosPurchaseSource = (db) => {
    const router = usePageRouter();
    const t = useTranslation();
    const { language } = useLanguage();
    const { use24Hour } = useDisplaySettings().state;
    const now = useNow();
    const { lastEntry } = useWalletState(db);
    const [listener] = usePurchaseListener();
    const title = t("nav.settings.wallet");
    const onPress = () => router.push("/settings/integrations/wallet");
    if (!listener.enabled || listener.allowed.size === 0) {
        return {
            connections: [],
            offers: [{ id: "wallet", label: title, logo: <ConnectionLogo id="googleWallet" />, onPress }],
        };
    }
    return {
        connections: [
            {
                detail:
                    lastEntry === null
                        ? undefined
                        : t("settings.hub.lastPayment", {
                              when: momentInWords(lastEntry.at, { language, now, t, use24Hour }),
                          }),
                id: "wallet",
                logo: (size) => <ConnectionLogo id="googleWallet" size={size} />,
                onPress,
                state: "active",
                title,
            },
        ],
        offers: [],
    };
};
