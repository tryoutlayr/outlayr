import { useRouter } from "expo-router";

import { onOffLabel } from "@/data/settings-core";
import { useTranslation } from "@/i18n/context";
import { usePurchaseListener } from "@/lib/use-purchase-listener";

import type { HubAutologRow, useHubAutologRows as useIosHubAutologRows } from "./hub-autolog-rows";
import { useBanksRow } from "./hub-banks-row";
import { useEmailsRow } from "./hub-emails-row";
import { useMercadoPagoRow } from "./hub-mercado-pago-row";

export const useHubAutologRows: typeof useIosHubAutologRows = () => {
    const router = useRouter();
    const t = useTranslation();
    const [listener] = usePurchaseListener();
    const walletOn = listener.enabled && listener.allowed.size > 0;
    const rows: HubAutologRow[] = [
        {
            key: "wallet",
            on: walletOn,
            props: {
                icon: "Wallet01",
                onPress: () => router.push("/settings/integrations/wallet"),
                title: t("nav.settings.wallet"),
                value: t(onOffLabel(walletOn)),
            },
        },
    ];
    const banksRow = useBanksRow();
    if (banksRow !== null) {
        rows.push(banksRow);
    }
    const emailsRow = useEmailsRow();
    if (emailsRow !== null) {
        rows.push(emailsRow);
    }
    const mercadoPagoRow = useMercadoPagoRow();
    if (mercadoPagoRow !== null) {
        rows.push(mercadoPagoRow);
    }
    return rows;
};
