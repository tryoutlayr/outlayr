import * as Cause from "effect/Cause";

import { AccountTile } from "@/components/account-tile";
import { PickerRow } from "@/components/list/list-row";
import { ICON_TILE_SIZE } from "@/components/settings/icon-tile";
import { SettingsCard } from "@/components/settings/settings-card";
import { Text } from "@/components/text";
import { useBankAccounts } from "@/data/accounts";
import { useMeta } from "@/data/app-meta";
import { useNow } from "@/data/use-now";
import { cardStatus } from "@/data/wallet-state-core";
import type { Database } from "@/db/client";
import { useLanguage, useTranslation } from "@/i18n/context";
import { SILENT } from "@/state/atom-command";
import { pickCardAccountCommand } from "@/state/lifecycle-commands";
import { useAtomAction } from "@/state/use-atom-action";

import { dayInWords } from "./connections";

const NO_ACCOUNT = "";
const UNPICKED = "unpicked";

/** Which account each card or bank app files into. Without `showEmpty`, nothing renders until one has been seen. */
export function HubCards({ db, showEmpty }: { db: Database; showEmpty: boolean }) {
    const t = useTranslation();
    const { language } = useLanguage();
    const now = useNow();
    const pickCardAccount = useAtomAction(
        pickCardAccountCommand,
        { onFailure: (cause) => console.warn("[outlayr] card pick failed", Cause.squash(cause)) },
        SILENT
    );
    const accounts = useBankAccounts(db);
    const cards = [...useMeta(db, "walletCards")].sort((a, b) => b.lastAt - a.lastAt);
    const options = [
        ...accounts.map((account) => ({ label: account.name, value: account.id })),
        { label: t("settings.wallet.unattached"), value: NO_ACCOUNT },
    ];
    if (cards.length === 0 && !showEmpty) {
        return null;
    }

    return (
        <SettingsCard footer={t("settings.wallet.cardsFooter")} title={t("settings.wallet.cardsSection")}>
            {cards.length === 0 ? (
                <Text className="text-footnote text-muted py-3">{t("settings.wallet.noCards")}</Text>
            ) : (
                cards.map((card) => {
                    const { account, asks: unpicked } = cardStatus(card.text, cards, accounts);
                    return (
                        <PickerRow
                            attention={!account}
                            detail={t("settings.hub.lastUsed", { when: dayInWords(card.lastAt, now, t, language) })}
                            icon="CreditCard"
                            key={card.text}
                            leading={account ? <AccountTile account={account} size={ICON_TILE_SIZE} /> : undefined}
                            onChange={(next) => {
                                if (next === UNPICKED) {
                                    return;
                                }
                                pickCardAccount({ accountId: next || null, db, text: card.text });
                            }}
                            options={
                                unpicked
                                    ? [{ label: t("settings.wallet.chooseAccount"), value: UNPICKED }, ...options]
                                    : options
                            }
                            title={card.text}
                            value={account?.id ?? (unpicked ? UNPICKED : NO_ACCOUNT)}
                        />
                    );
                })
            )}
        </SettingsCard>
    );
}
