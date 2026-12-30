import { ScrollView, View } from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";
import { useCSSVariable } from "uniwind";

import { AccountPickMark } from "@/components/account-pick-mark";
import { riseEntering } from "@/components/first-run-motion";
import { ChoiceCard } from "@/components/ori-step/choice-card";
import { OriStep } from "@/components/ori-step/ori-step";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { oriProgress } from "@/domain/onboarding-steps";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useHaptics } from "@/lib/use-haptics";
import { useReopening } from "@/state/onboarding-reopen";

import { currencyName, useMoneyStep } from "../money";

export function OriMoney() {
    const t = useTranslation();
    const { language } = useLanguage();
    const haptics = useHaptics();
    const reduced = useReducedMotion();
    const reopening = useReopening();
    const largeText = useAccessibilityTextSize();
    const { code, failed, isChecked, isHeld, openCurrencies, overFree, picker, picks, save, saving, slow, toggle } =
        useMoneyStep("ori");
    // SAFETY: both are declared in global.css for both schemes, so they always resolve.
    const [muted, markerInk] = useCSSVariable(["--color-fr-muted", "--color-fr-brand-ink"]) as [string, string];

    return (
        <OriStep
            action={{
                disabled: saving,
                label: slow ? t("onboarding.accounts.creating") : t("common.continue"),
                onPress: () => save(false),
            }}
            error={failed ? t("onboarding.accounts.failed") : null}
            footnote={overFree}
            progress={oriProgress("money")}
            skip={{ label: t("onboarding.accounts.skip"), onPress: () => save(true) }}
            staggered
            title={t("onboarding.ori.money.title")}
        >
            <ScrollView
                alwaysBounceVertical={false}
                className="-mx-6 flex-1"
                contentContainerClassName="flex-row flex-wrap justify-between gap-y-3 px-6 pb-2"
            >
                <Animated.View className="w-full" entering={riseEntering(2, reduced, reopening)}>
                    <ChoiceCard
                        accessibilityHint={t("onboarding.currency.openHint")}
                        accessibilityRole="button"
                        className={cn(
                            "min-h-14 justify-between px-4 py-3",
                            largeText ? "gap-1" : "flex-row items-center gap-3"
                        )}
                        onPress={openCurrencies}
                        selected={false}
                    >
                        <Text
                            className={cn("font-sans-semibold text-body text-fr-ink", !largeText && "flex-1")}
                            numberOfLines={largeText ? undefined : 1}
                        >
                            {`${code} · ${currencyName(code, language)}`}
                        </Text>
                        <Text className="font-sans-medium text-subtitle text-fr-vermilion">
                            {t("onboarding.currency.change")}
                        </Text>
                    </ChoiceCard>
                </Animated.View>
                {picks.map((pick, index) => {
                    const selected = isChecked(pick);
                    return (
                        <Animated.View
                            entering={riseEntering(3 + Math.floor(index / 2), reduced, reopening)}
                            key={pick.id}
                            style={{ width: largeText ? "100%" : "48.2%" }}
                        >
                            <ChoiceCard
                                accessibilityRole="checkbox"
                                className="min-h-16 flex-row items-center gap-2.5 px-3 py-2.5"
                                disabled={isHeld(pick) || saving}
                                onPress={() => {
                                    haptics("selection");
                                    toggle(pick.id);
                                }}
                                selected={selected}
                            >
                                <AccountPickMark domain={pick.domain} muted={selected ? markerInk : muted} />
                                <View className="flex-1">
                                    <Text
                                        className={cn(
                                            "font-sans-semibold text-subtitle",
                                            selected ? "text-fr-brand-ink" : "text-fr-ink"
                                        )}
                                        numberOfLines={largeText ? undefined : 2}
                                    >
                                        {pick.label}
                                    </Text>
                                </View>
                            </ChoiceCard>
                        </Animated.View>
                    );
                })}
            </ScrollView>
            {picker}
        </OriStep>
    );
}
