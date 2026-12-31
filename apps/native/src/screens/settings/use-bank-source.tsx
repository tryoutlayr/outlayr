import { useRouter } from "expo-router";

import { BankLogo, ConnectionLogo } from "@/components/settings/connection-logo";
import { useNow } from "@/data/use-now";
import { BANK_LINK_ROUTE, byInstitution } from "@/domain/linked-banks";
import type { LinkedBankAccount } from "@/domain/linked-banks";
import { useBankConnectEntry } from "@/hooks/use-bank-connect-entry";
import { useBankEntry, useBankOverview } from "@/hooks/use-bank-overview";
import { useLanguage, useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import type { Language } from "@/i18n/languages";

import { dayInWords, NO_SOURCE } from "./connections";
import type { ConnectionSource } from "./connections";

const NO_ACCOUNTS: readonly LinkedBankAccount[] = [];

function bankDetail(
    accounts: readonly LinkedBankAccount[],
    { language, now, t }: { language: Language; now: number; t: TranslateFn }
): string {
    if (accounts.some((account) => account.status === "relink")) {
        return t("settings.mercadoPago.hub.expired");
    }
    if (accounts.every((account) => account.status === "disconnected")) {
        return t("settings.banks.ended");
    }
    const count = t("accounts.census", { count: accounts.length });
    const pulledAt = Math.max(...accounts.map((account) => account.pulledAt ?? 0));
    return pulledAt === 0
        ? count
        : `${count}, ${t("settings.banks.pulledAt", { when: dayInWords(pulledAt, now, t, language) })}`;
}

/** One row for each linked bank, and a tile to link the first or another. */
export function useBankSource(): ConnectionSource {
    const router = useRouter();
    const t = useTranslation();
    const { language } = useLanguage();
    const now = useNow();
    const { shown } = useBankEntry();
    const overview = useBankOverview();
    const accounts = overview.kind === "ready" ? overview.overview.accounts : NO_ACCOUNTS;
    const offersFirst = shown && accounts.length === 0;
    const trackBankClick = useBankConnectEntry("settings_integrations", offersFirst);
    if (!shown) {
        return NO_SOURCE;
    }
    return {
        connections: byInstitution(accounts).map(({ accounts: linked, institution }) => ({
            detail: bankDetail(linked, { language, now, t }),
            id: `bank-${institution}`,
            logo: (size) => <BankLogo institution={institution} size={size} />,
            onPress: () => router.push("/settings/integrations/banks"),
            state: linked.every((account) => account.status === "active") ? "active" : "expired",
            title: institution,
        })),
        offers: [
            {
                id: "banks",
                label: t(offersFirst ? "settings.hub.banks" : "settings.hub.anotherBank"),
                logo: <ConnectionLogo id="banks" />,
                onPress: () => {
                    if (offersFirst) {
                        trackBankClick(false);
                    }
                    router.push(offersFirst ? "/settings/integrations/banks" : BANK_LINK_ROUTE);
                },
            },
        ],
    };
}
