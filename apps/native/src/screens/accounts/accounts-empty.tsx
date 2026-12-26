import { useRouter } from "expo-router";
import { Pressable, View } from "react-native";

import { ExpenseDrawing } from "@/components/expense-drawing";
import { Text } from "@/components/text";
import { BANK_LINK_ROUTE, bankLinkRegion } from "@/domain/linked-banks";
import { useBankConnectEntry } from "@/hooks/use-bank-connect-entry";
import { useBankEntry } from "@/hooks/use-bank-overview";
import { useOpenPaywall, useCreateAccount, useCreateLiability } from "@/hooks/use-pro-gate";
import { useRegionCode } from "@/hooks/use-region-code";
import { useTranslation } from "@/i18n/context";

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

    const createAccount = useCreateAccount();
    const liability = useCreateLiability();
    const choices = [
        {
            art: "Cash",
            label: t("transaction.paidVia.option.cash"),
            open: () => router.push({ pathname: "/accounts/create", params: { kind: "cash" } }),
        },
        { art: "Bank", label: t("accounts.first.bank"), open: createAccount },
        { art: "Card", label: t("debts.add.liability"), open: liability },
    ] as const;
    return (
        <View className="w-full max-w-[480px] gap-3 self-center py-4">
            <Text className="text-title font-sans-bold text-foreground">{t("accounts.first.title")}</Text>
            <View>
                {choices.map((choice) => (
                    <Pressable
                        key={choice.art}
                        accessibilityRole="button"
                        className="border-border flex-row items-center gap-4 border-b py-2 active:opacity-60"
                        onPress={choice.open}
                    >
                        <ExpenseDrawing preset={choice.art} size={56} />
                        <Text className="font-sans-semibold text-foreground text-body flex-1">{choice.label}</Text>
                        <Text className="text-tint text-title">›</Text>
                    </Pressable>
                ))}
            </View>
            <Pressable
                accessibilityRole="button"
                className="min-h-12 items-center justify-center"
                onPress={() => router.push({ pathname: "/debts/new", params: { verb: "lent" } })}
            >
                <Text className="text-tint text-body font-sans-semibold">{t("debts.add.person")}</Text>
            </Pressable>
            {action}
        </View>
    );
}
