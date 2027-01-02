import * as Cause from "effect/Cause";
import { useLocalSearchParams } from "expo-router";
import { HeaderHeightContext } from "expo-router/react-navigation";
import { useContext, useRef } from "react";
import { Platform, ScrollView, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AccountTile } from "@/components/account-tile";
import { CloseToolbar } from "@/components/close-toolbar";
import { SHEET_CARD_GAP } from "@/components/currency-picker-sheet";
import { ChoiceRow } from "@/components/list/list-row";
import { CONNECTION_ROW_LOGO } from "@/components/settings/connection-row";
import { SettingsCard } from "@/components/settings/settings-card";
import { SheetHeader } from "@/components/sheet-header";
import { useSheetBottomPadding } from "@/components/use-sheet-insets";
import { useDatabase } from "@/contexts/local-data-context";
import { useBankAccounts } from "@/data/accounts";
import { useMeta } from "@/data/app-meta";
import { cardStatus } from "@/data/wallet-state-core";
import { pickerOrder } from "@/domain/account-order";
import { useTranslation } from "@/i18n/context";
import { SHEET_HEADER_HEIGHT } from "@/navigation/material-chrome";
import { usePageRouter } from "@/navigation/page-router";
import { SILENT } from "@/state/atom-command";
import { pickCardAccountCommand } from "@/state/lifecycle-commands";
import { useAtomAction } from "@/state/use-atom-action";

import { cardParam } from "./card-param";

const SHEET_BOTTOM = 28;
const ANDROID = Platform.OS === "android";

/** The account one card, or one bank app, files its purchases into. */
export function CardAccountSheet() {
    const params = useLocalSearchParams<{ card?: string }>();
    const db = useDatabase();
    const router = usePageRouter();
    const t = useTranslation();
    const headerHeight = useContext(HeaderHeightContext) ?? 0;
    const bottom = useSheetBottomPadding(SHEET_BOTTOM);
    const { height } = useWindowDimensions();
    const { top } = useSafeAreaInsets();
    const pickCardAccount = useAtomAction(
        pickCardAccountCommand,
        { onFailure: (cause) => console.warn("[outlayr] card pick failed", Cause.squash(cause)) },
        SILENT
    );
    const banks = useBankAccounts(db);
    const accounts = pickerOrder(banks, useMeta(db, "accountsByHand"));
    const cards = useMeta(db, "walletCards");
    const card = cards.find(({ text }) => cardParam(text) === params.card)?.text ?? "";
    const { account, asks } = cardStatus(card, cards, banks);
    const picked = useRef(false);
    const pick = (accountId: string | null) => {
        if (picked.current) {
            return;
        }
        picked.current = true;
        pickCardAccount({ accountId, db, text: card });
        router.back();
    };

    return (
        <View>
            <SheetHeader title={t("settings.wallet.logInto")} />
            <CloseToolbar placement="right" />
            <ScrollView
                contentContainerStyle={{
                    paddingBottom: bottom,
                    paddingHorizontal: 16,
                    paddingTop: ANDROID ? 0 : headerHeight,
                }}
                contentInsetAdjustmentBehavior="never"
                showsVerticalScrollIndicator={false}
                style={{ maxHeight: height - top - SHEET_CARD_GAP - (ANDROID ? SHEET_HEADER_HEIGHT : 0) }}
            >
                <SettingsCard footer={t("settings.wallet.logIntoFooter")} title={card}>
                    {accounts.map((option) => (
                        <ChoiceRow
                            key={option.id}
                            label={option.name}
                            leading={<AccountTile account={option} size={CONNECTION_ROW_LOGO} />}
                            onPress={() => pick(option.id)}
                            selected={option.id === account?.id}
                        />
                    ))}
                    <ChoiceRow
                        label={t("settings.wallet.unattached")}
                        onPress={() => pick(null)}
                        selected={!account && !asks}
                    />
                </SettingsCard>
            </ScrollView>
        </View>
    );
}
