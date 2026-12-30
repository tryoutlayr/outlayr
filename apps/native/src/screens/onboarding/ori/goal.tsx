import { HugeiconsIcon } from "@hugeicons/react-native";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ScrollView, View } from "react-native";
import Animated, { LinearTransition, useReducedMotion } from "react-native-reanimated";
import { useCSSVariable } from "uniwind";

import { riseEntering } from "@/components/first-run-motion";
import { ChoiceCard } from "@/components/ori-step/choice-card";
import { OriHold } from "@/components/ori-step/ori-scene";
import { OriStep } from "@/components/ori-step/ori-step";
import { settingsIcon } from "@/components/settings/settings-icons";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useDatabase } from "@/contexts/local-data-context";
import { useMeta } from "@/data/app-meta";
import type { MoneyGoal } from "@/domain/money-goal";
import { oriProgress } from "@/domain/onboarding-steps";
import { useTranslation } from "@/i18n/context";
import { useOnChange } from "@/lib/lifecycle";
import { useHaptics } from "@/lib/use-haptics";
import { useReopening } from "@/state/onboarding-reopen";
import { EASE_OUT } from "@/theme/motion";

import { GOALS, useChooseGoal } from "../goal";

const CARD_MOVE = LinearTransition.duration(220).easing(EASE_OUT);

export function OriGoal() {
    const db = useDatabase();
    const t = useTranslation();
    const haptics = useHaptics();
    const reduced = useReducedMotion();
    const reopening = useReopening();
    const { edit } = useLocalSearchParams<{ edit?: string }>();
    const stored = useMeta(db, "moneyGoal");
    const [picked, setPicked] = useState<MoneyGoal | null>(stored);
    // The plan edits this on its own screen, and coming back here must not bring the old answer with it.
    useOnChange([stored], () => {
        setPicked(stored);
    });
    const choose = useChooseGoal(edit === "1", "ori");
    // SAFETY: both are declared in global.css for both schemes, so they always resolve.
    const [ink, markerInk] = useCSSVariable(["--color-fr-ink", "--color-fr-brand-ink"]) as [string, string];

    return (
        <OriStep
            action={{
                disabled: picked === null,
                label: t("common.continue"),
                onPress: () => {
                    if (picked !== null) {
                        choose(picked);
                    }
                },
            }}
            progress={oriProgress("goal")}
            staggered
            title={t("onboarding.ori.goal.title")}
        >
            <ScrollView
                alwaysBounceVertical={false}
                // Up under the title, so Ori isn't cut off when she holds the first card.
                className="-mx-6 -mt-10 flex-1"
                contentContainerClassName="gap-3.5 px-6 pt-16 pb-2"
            >
                {GOALS.map((goal, index) => {
                    const selected = picked === goal.value;
                    return (
                        <Animated.View
                            entering={riseEntering(2 + index, reduced, reopening)}
                            key={goal.value}
                            layout={reduced ? undefined : CARD_MOVE}
                            // Android draws siblings in order, so without this the next card covers her paw.
                            style={{ zIndex: selected ? 1 : 0 }}
                        >
                            <ChoiceCard
                                accessibilityRole="radio"
                                className="min-h-18 flex-row items-center gap-3.5 py-3 pr-17 pl-4"
                                onPress={() => {
                                    haptics("selection");
                                    setPicked(goal.value);
                                }}
                                selected={selected}
                            >
                                <HugeiconsIcon
                                    color={selected ? markerInk : ink}
                                    icon={settingsIcon(goal.icon)}
                                    size={24}
                                    strokeWidth={2}
                                />
                                <View className="flex-1">
                                    <Text
                                        className={cn(
                                            "font-sans-semibold text-body",
                                            selected ? "text-fr-brand-ink" : "text-fr-ink"
                                        )}
                                    >
                                        {t(goal.label)}
                                    </Text>
                                    {selected ? (
                                        <Text className="text-footnote text-fr-brand-ink pt-0.5 leading-snug">
                                            {t(goal.answer)}
                                        </Text>
                                    ) : null}
                                </View>
                            </ChoiceCard>
                            {selected ? <OriHold /> : null}
                        </Animated.View>
                    );
                })}
            </ScrollView>
        </OriStep>
    );
}
