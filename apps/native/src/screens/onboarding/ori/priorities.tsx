import { useState } from "react";
import { ScrollView, View } from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";
import { useCSSVariable } from "uniwind";

import { CategoryIcon } from "@/components/category-icon";
import { riseEntering } from "@/components/first-run-motion";
import { ChoiceCard } from "@/components/ori-step/choice-card";
import { OriStep } from "@/components/ori-step/ori-step";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useDatabase } from "@/contexts/local-data-context";
import { useMeta } from "@/data/app-meta";
import { useCategoriesByNamespace } from "@/data/categories";
import { togglePriority } from "@/domain/onboarding-picks";
import { oriProgress } from "@/domain/onboarding-steps";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useTranslation } from "@/i18n/context";
import { useOnChange } from "@/lib/lifecycle";
import { useHaptics } from "@/lib/use-haptics";
import { useReopening } from "@/state/onboarding-reopen";
import { useColors } from "@/theme/use-colors";

import { useSavePicks } from "./use-save-picks";

const SHOWN = 10;

export function OriPriorities() {
    const db = useDatabase();
    const t = useTranslation();
    const haptics = useHaptics();
    const reduced = useReducedMotion();
    const reopening = useReopening();
    const largeText = useAccessibilityTextSize();
    const colors = useColors();
    const stored = useMeta(db, "onboardingPicks").priorities;
    const [picked, setPicked] = useState(stored);
    // The plan edits this on its own screen, and coming back here must not bring the old answer with it.
    useOnChange([stored.join("|")], () => {
        setPicked(stored);
    });
    const categories = useCategoriesByNamespace(db, false).slice(0, SHOWN);
    // SAFETY: declared in global.css for both schemes, so it always resolves.
    const [markerInk] = useCSSVariable(["--color-fr-brand-ink"]) as [string];

    const { busy, error, save } = useSavePicks("/onboarding/subscriptions");

    return (
        <OriStep
            action={{
                disabled: picked.length === 0 || busy,
                label: t("common.continue"),
                onPress: () => save(() => ({ priorities: picked })),
            }}
            body={t("onboarding.ori.priorities.body")}
            error={error}
            progress={oriProgress("priorities")}
            staggered
            title={t("onboarding.ori.priorities.title")}
        >
            <ScrollView
                alwaysBounceVertical={false}
                className="-mx-6 flex-1"
                contentContainerClassName="flex-row flex-wrap justify-between gap-y-3 px-6 pb-2"
            >
                {categories.map((category, index) => {
                    const selected = picked.includes(category.id);
                    return (
                        <Animated.View
                            entering={riseEntering(2 + Math.floor(index / 2), reduced, reopening)}
                            key={category.id}
                            style={{ width: largeText ? "100%" : "48.2%" }}
                        >
                            <ChoiceCard
                                accessibilityRole="checkbox"
                                className="min-h-22 justify-between gap-2 p-3.5"
                                onPress={() => {
                                    haptics("selection");
                                    setPicked(togglePriority(picked, category.id));
                                }}
                                selected={selected}
                            >
                                <View>
                                    <CategoryIcon
                                        color={selected ? markerInk : (category.color ?? colors.foreground)}
                                        name={category.icon}
                                        size={24}
                                    />
                                </View>
                                <Text
                                    className={cn(
                                        "font-sans-semibold text-subtitle",
                                        selected ? "text-fr-brand-ink" : "text-fr-ink"
                                    )}
                                    numberOfLines={largeText ? undefined : 2}
                                >
                                    {category.name}
                                </Text>
                            </ChoiceCard>
                        </Animated.View>
                    );
                })}
            </ScrollView>
        </OriStep>
    );
}
