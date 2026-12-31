import { useRouter } from "expo-router";
import type { ComponentProps } from "react";

import type { LinkRow } from "@/components/list/list-row";
import { onOffLabel } from "@/data/settings-core";
import { useWalletState } from "@/data/use-wallet-state";
import type { Database } from "@/db/client";
import { formatSentenceDate } from "@/domain/dates";
import { useLanguage, useTranslation } from "@/i18n/context";
import { TRIGGERS_IN_SHORTCUTS } from "@/lib/wallet-shortcut";

import { useBanksRow } from "./hub-banks-row";
import { useEmailsRow } from "./hub-emails-row";
import { useMercadoPagoRow } from "./hub-mercado-pago-row";

export interface HubAutologRow {
    readonly key: string;
    readonly on: boolean;
    readonly props: ComponentProps<typeof LinkRow>;
}

export function useHubAutologRows(db: Database): readonly HubAutologRow[] {
    const router = useRouter();
    const t = useTranslation();
    const { language } = useLanguage();
    const { applePayOn, lastEntry, lastNotification, lastRunAt } = useWalletState(db);
    const lastUsed = (at: number | undefined) =>
        at === undefined
            ? undefined
            : t("settings.wallet.lastTap", { when: formatSentenceDate(new Date(at), language) });
    const rows: HubAutologRow[] = [
        {
            key: "wallet",
            on: applePayOn,
            props: {
                detail: applePayOn ? lastUsed(lastRunAt ?? lastEntry?.at) : undefined,
                icon: "Wallet01",
                onPress: () => router.push("/settings/integrations/wallet"),
                title: t("nav.settings.wallet"),
                value: t(onOffLabel(applePayOn)),
            },
        },
    ];
    if (TRIGGERS_IN_SHORTCUTS) {
        rows.push({
            key: "bank",
            on: lastNotification != null,
            props: {
                detail: lastUsed(lastNotification?.at),
                icon: "Bank",
                onPress: () => router.push("/settings/integrations/bank"),
                title: t("settings.wallet.bankSection"),
                value: t(onOffLabel(lastNotification != null)),
            },
        });
    }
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
}
