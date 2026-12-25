import { useRouter } from "expo-router";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { HeroNumber } from "@/components/amount-text";
import { FilledButton } from "@/components/filled-button";
import { MonoLabel } from "@/components/mono-label";
import { Text } from "@/components/text";
import type { Account } from "@/data/accounts-core";
import { debtChoices, debtStanding } from "@/domain/debt-choices";
import type { DebtChoice, DebtStanding } from "@/domain/debt-choices";
import type { TranslationKey } from "@/i18n/catalog";
import { useTranslation } from "@/i18n/context";
import { withAlpha } from "@/theme/shade";
import { useMaterialColors } from "@/theme/use-material-colors";

export { PersonToolbar } from "./person-toolbar";

const STANDING_LABEL = {
    owesYou: "debts.person.owesYou",
    settled: "debts.person.settled",
    youOwe: "debts.person.youOwe",
} as const satisfies Record<DebtStanding, TranslationKey>;

const PRESSED_ALPHA = 0.12;

interface PersonHeroProps {
    account: Account;
    /** Negative when you owe them. */
    balance: number;
    plan: ReactNode;
    showCents: boolean;
    terms: ReactNode;
}

export function PersonHero({ account, balance, plan, showCents, terms }: PersonHeroProps) {
    const router = useRouter();
    const t = useTranslation();
    const m3 = useMaterialColors();
    const standing = debtStanding(balance, account.currency);
    const [firstChoice, secondChoice] = debtChoices(standing);
    const buttonFor = (choice: DebtChoice) => ({
        label: t(choice.labelKey),
        onPress: () => router.push({ params: { personId: account.id, verb: choice.verb }, pathname: "/debts/new" }),
    });
    const first = buttonFor(firstChoice);
    const second = buttonFor(secondChoice);

    return (
        <View className="items-center gap-1 pt-6 pb-4">
            <MonoLabel>{t(STANDING_LABEL[standing])}</MonoLabel>
            <HeroNumber amount={Math.abs(balance)} code={account.currency} showCents={showCents} sign="" />
            {terms}
            {plan}
            <View className="w-full flex-row gap-3 pt-5">
                <View className="flex-1">
                    <FilledButton label={first.label} onPress={first.onPress} />
                </View>
                <View className="flex-1">
                    <Pressable
                        accessibilityRole="button"
                        android_ripple={{ color: withAlpha(m3.onSecondaryContainer, PRESSED_ALPHA) }}
                        className="bg-m3-secondary-container h-14 items-center justify-center overflow-hidden rounded-full px-6"
                        onPress={second.onPress}
                    >
                        <Text className="font-sans-medium text-body text-m3-on-secondary-container">
                            {second.label}
                        </Text>
                    </Pressable>
                </View>
            </View>
        </View>
    );
}
