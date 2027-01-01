import { BankLogo, ConnectionLogo } from "@/components/settings/connection-logo";
import { useNow } from "@/data/use-now";
import { BANK_LINK_ROUTE, byInstitution } from "@/domain/linked-banks";
import type { LinkedBankAccount } from "@/domain/linked-banks";
import { useBankConnectEntry } from "@/hooks/use-bank-connect-entry";
import { useBankEntry, useBankOverview } from "@/hooks/use-bank-overview";
import { useLanguage, useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import type { Language } from "@/i18n/languages";
import { usePageRouter } from "@/navigation/page-router";

import { dayInWords, NO_SOURCE } from "./connections";
import type { Connection, ConnectionSource } from "./connections";

const NO_ACCOUNTS: readonly LinkedBankAccount[] = [];

/** How a bank is doing, over all its accounts. One that needs a new sign-in outweighs the rest. */
function bankState(
    accounts: readonly LinkedBankAccount[],
    { language, now, t }: { language: Language; now: number; t: TranslateFn }
): Pick<Connection, "detail" | "state"> {
    if (accounts.some((account) => account.status === "relink")) {
        return { detail: t("settings.mercadoPago.hub.expired"), state: "expired" };
    }
    const active = accounts.filter((account) => account.status === "active");
    if (active.length === 0) {
        return { detail: t("settings.banks.ended"), state: "ended" };
    }
    const count = t("accounts.census", { count: active.length });
    const pulledAt = Math.max(...active.map((account) => account.pulledAt ?? 0));
    return {
        detail:
            pulledAt === 0
                ? count
                : `${count}, ${t("settings.banks.pulledAt", { when: dayInWords(pulledAt, now, t, language) })}`,
        state: "active",
    };
}

/** One row for each linked bank, and a tile to link the first or another. `offered` is false where no tile shows. */
export function useBankSource(offered: boolean): ConnectionSource {
    const router = usePageRouter();
    const t = useTranslation();
    const { language } = useLanguage();
    const now = useNow();
    const { shown } = useBankEntry();
    const overview = useBankOverview();
    const accounts = overview.kind === "ready" ? overview.overview.accounts : NO_ACCOUNTS;
    const offersFirst = shown && accounts.length === 0;
    const trackBankClick = useBankConnectEntry("settings_integrations", offered && offersFirst);
    if (!shown) {
        return NO_SOURCE;
    }
    return {
        connections: byInstitution(accounts).map(({ accounts: linked, institution }) => ({
            ...bankState(linked, { language, now, t }),
            id: `bank:${institution}`,
            logo: (size) => <BankLogo institution={institution} size={size} />,
            onPress: () => router.push("/settings/integrations/banks"),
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
