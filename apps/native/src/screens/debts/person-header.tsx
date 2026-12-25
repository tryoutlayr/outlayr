import { useRouter } from "expo-router";
import { Button } from "panelui-native/components/button";
import type { ReactNode } from "react";
import { View } from "react-native";

import { HeroNumber } from "@/components/amount-text";
import { MonoLabel } from "@/components/mono-label";
import type { Account } from "@/data/accounts-core";
import { debtChoices, debtStanding } from "@/domain/debt-choices";
import type { DebtStanding } from "@/domain/debt-choices";
import type { TranslationKey } from "@/i18n/catalog";
import { useTranslation } from "@/i18n/context";

export { PersonToolbar } from "./person-toolbar";

const STANDING_LABEL = {
    owesYou: "debts.person.owesYou",
    settled: "debts.person.settled",
    youOwe: "debts.person.youOwe",
} as const satisfies Record<DebtStanding, TranslationKey>;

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
    const standing = debtStanding(balance, account.currency);

    return (
        <View className="items-center gap-1 pt-6 pb-4">
            <MonoLabel>{t(STANDING_LABEL[standing])}</MonoLabel>
            <HeroNumber amount={Math.abs(balance)} code={account.currency} showCents={showCents} sign="" />
            {terms}
            {plan}
            <View className="w-full flex-row gap-3 pt-5">
                {debtChoices(standing).map((choice, index) => (
                    <View className="flex-1" key={choice.verb}>
                        <Button
                            className="rounded-full"
                            fullWidth
                            onPress={() =>
                                router.push({
                                    params: { personId: account.id, verb: choice.verb },
                                    pathname: "/debts/new",
                                })
                            }
                            size="md"
                            variant={index === 0 ? "primary" : "secondary"}
                        >
                            {t(choice.labelKey)}
                        </Button>
                    </View>
                ))}
            </View>
        </View>
    );
}
