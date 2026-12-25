import { useRouter } from "expo-router";
import { Pressable, View } from "react-native";

import { EmptyState } from "@/components/empty-state";
import { Tile } from "@/components/empty-state-parts";
import { Text } from "@/components/text";
import { BANK_LINK_ROUTE, bankLinkRegion } from "@/domain/linked-banks";
import { useBankConnectEntry } from "@/hooks/use-bank-connect-entry";
import { useBankEntry } from "@/hooks/use-bank-overview";
import { useOpenPaywall } from "@/hooks/use-pro-gate";
import { useRegionCode } from "@/hooks/use-region-code";
import { useTranslation } from "@/i18n/context";

/** Banks link only in the US and Canada, so there an empty wallet offers a bank before a manual account. */
export function AccountsEmpty() {
    const t = useTranslation();
    const router = useRouter();
    const banks = useBankEntry();
    const openPaywall = useOpenPaywall();
    const offersBank = bankLinkRegion(useRegionCode()) && banks.shown;
    const needsPlan = banks.access === "plan";

    const trackBankClick = useBankConnectEntry("accounts_empty", offersBank);

    const linkBank = () => {
        trackBankClick(needsPlan);
        if (needsPlan) {
            openPaywall("banks");
        } else {
            router.push(BANK_LINK_ROUTE);
        }
    };

    const action = offersBank ? (
        <View className="items-center gap-3">
            <Pressable
                accessibilityHint={needsPlan ? t("accounts.emptyBankPlan") : undefined}
                accessibilityRole="button"
                className="bg-accent rounded-full px-7 py-3.5 active:opacity-80"
                onPress={linkBank}
                testID="accounts-empty-link-bank"
            >
                <Text className="font-sans-semibold text-accent-foreground text-body">
                    {t("accounts.add.connectBank")}
                </Text>
            </Pressable>
            {needsPlan ? (
                <Text className="text-muted-foreground text-subtitle text-center">{t("accounts.emptyBankPlan")}</Text>
            ) : null}
        </View>
    ) : undefined;

    return (
        <EmptyState
            action={action}
            body={t("accounts.empty")}
            mark={
                <View className="flex-row items-center" style={{ gap: MARK_GAP }}>
                    <Tile opacity={1} size={MARK_TILE} />
                    <Tile opacity={0.6} size={MARK_TILE} />
                    <Tile opacity={0.28} size={MARK_TILE} />
                </View>
            }
            tier="takeover"
        />
    );
}

const MARK_TILE = 34;
const MARK_GAP = 11;
