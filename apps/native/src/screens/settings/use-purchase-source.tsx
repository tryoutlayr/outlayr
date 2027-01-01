import { ConnectionLogo } from "@/components/settings/connection-logo";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { useNow } from "@/data/use-now";
import { useWalletState } from "@/data/use-wallet-state";
import type { Database } from "@/db/client";
import { useLanguage, useTranslation } from "@/i18n/context";
import { TRIGGERS_IN_SHORTCUTS } from "@/lib/wallet-shortcut";
import { usePageRouter } from "@/navigation/page-router";

import { momentInWords } from "./connections";
import type { Connection, ConnectionOffer, ConnectionSource } from "./connections";

/** Apple Pay and, where Shortcuts can read them, the bank's notifications. */
export function usePurchaseSource(db: Database): ConnectionSource {
    const router = usePageRouter();
    const t = useTranslation();
    const { language } = useLanguage();
    const { use24Hour } = useDisplaySettings().state;
    const now = useNow();
    const { applePayOn, lastEntry, lastNotification, lastRunAt } = useWalletState(db);
    const connections: Connection[] = [];
    const offers: ConnectionOffer[] = [];

    const openWallet = () => router.push("/settings/integrations/wallet");
    if (applePayOn) {
        const when = (at: number) => momentInWords(at, { language, now, t, use24Hour });
        let detail: string | undefined;
        if (lastEntry !== null && !lastEntry.push) {
            detail = t("settings.hub.lastPayment", { when: when(lastEntry.at) });
        } else if (lastRunAt !== null) {
            // The shortcut also runs for a declined card, so a run on its own is not a payment.
            detail = t("settings.hub.lastUsed", { when: when(lastRunAt) });
        }
        connections.push({
            detail,
            id: "wallet",
            logo: (size) => <ConnectionLogo id="applePay" size={size} />,
            onPress: openWallet,
            state: "active",
            title: t("nav.settings.wallet"),
        });
    } else {
        offers.push({
            id: "wallet",
            label: t("nav.settings.wallet"),
            logo: <ConnectionLogo id="applePay" />,
            onPress: openWallet,
        });
    }

    const openNotifications = () => router.push("/settings/integrations/bank");
    if (lastNotification !== null && TRIGGERS_IN_SHORTCUTS) {
        connections.push({
            detail: t("settings.hub.lastUsed", {
                when: momentInWords(lastNotification.at, { language, now, t, use24Hour }),
            }),
            id: "bank-notifications",
            logo: (size) => <ConnectionLogo id="bankNotifications" size={size} />,
            onPress: openNotifications,
            state: "active",
            title: t("settings.wallet.bankSection"),
        });
    } else if (TRIGGERS_IN_SHORTCUTS) {
        offers.push({
            id: "bank-notifications",
            label: t("settings.wallet.bankSection"),
            logo: <ConnectionLogo id="bankNotifications" />,
            onPress: openNotifications,
        });
    }
    return { connections, offers };
}
