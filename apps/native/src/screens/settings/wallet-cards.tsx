import { AccountTile } from "@/components/account-tile";
import { LinkRow } from "@/components/list/list-row";
import { CONNECTION_ROW_LOGO } from "@/components/settings/connection-row";
import { IconTile } from "@/components/settings/icon-tile";
import { SettingsCard } from "@/components/settings/settings-card";
import { useBankAccounts } from "@/data/accounts";
import { useMeta } from "@/data/app-meta";
import { useNow } from "@/data/use-now";
import { cardStatus } from "@/data/wallet-state-core";
import type { Database } from "@/db/client";
import { useLanguage, useTranslation } from "@/i18n/context";
import { usePageRouter } from "@/navigation/page-router";

import { cardParam } from "./card-param";
import { dayInWords } from "./connections";

/** Which account each card files into. A row opens the sheet that changes it. */
export function WalletCards({ db }: { db: Database }) {
    const t = useTranslation();
    const router = usePageRouter();
    const { language } = useLanguage();
    const now = useNow();
    const accounts = useBankAccounts(db);
    const cards = [...useMeta(db, "walletCards")].sort((a, b) => b.lastAt - a.lastAt);
    return (
        <SettingsCard footer={t("settings.wallet.cardsFooter")} title={t("settings.wallet.cardsSection")}>
            {cards.length === 0 ? (
                <LinkRow title={t("settings.wallet.noCards")} />
            ) : (
                cards.map((card) => {
                    const { account, asks } = cardStatus(card.text, cards, accounts);
                    const unfiled = asks ? "settings.wallet.chooseAccount" : "settings.wallet.unattached";
                    return (
                        <LinkRow
                            detail={
                                account
                                    ? t("settings.wallet.logsInto", { account: account.name })
                                    : t("settings.hub.lastUsed", { when: dayInWords(card.lastAt, now, t, language) })
                            }
                            key={card.text}
                            leading={
                                account ? (
                                    <AccountTile account={account} size={CONNECTION_ROW_LOGO} />
                                ) : (
                                    <IconTile icon="CreditCard" size={CONNECTION_ROW_LOGO} />
                                )
                            }
                            onPress={() =>
                                router.push({
                                    params: { card: cardParam(card.text) },
                                    pathname: "/settings/integrations/card",
                                })
                            }
                            title={card.text}
                            value={account ? undefined : t(unfiled)}
                            valueTone={asks ? "danger" : "muted"}
                        />
                    );
                })
            )}
        </SettingsCard>
    );
}
