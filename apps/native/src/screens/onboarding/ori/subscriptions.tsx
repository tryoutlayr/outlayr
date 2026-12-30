import { useRouter } from "expo-router";
import { ScrollView, View } from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";
import { useCSSVariable } from "uniwind";

import { CategoryIcon } from "@/components/category-icon";
import { riseEntering } from "@/components/first-run-motion";
import { OriScene } from "@/components/ori-step/ori-scene";
import { OriStep } from "@/components/ori-step/ori-step";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { oriProgress } from "@/domain/onboarding-steps";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import type { TranslationKey } from "@/i18n/catalog";
import { useTranslation } from "@/i18n/context";
import { useReopening } from "@/state/onboarding-reopen";

const CHARGES = [
    { icon: "Tv01", name: "onboarding.ori.subscriptions.streaming" },
    { icon: "MusicNote01", name: "icons.name.music" },
    { icon: "Dumbbell01", name: "onboarding.ori.subscriptions.gym" },
] as const satisfies readonly { icon: string; name: TranslationKey }[];

const ORI_WIDTH = 168;

export function OriSubscriptions() {
    const router = useRouter();
    const t = useTranslation();
    const reduced = useReducedMotion();
    const reopening = useReopening();
    const largeText = useAccessibilityTextSize();
    // SAFETY: declared in global.css for both schemes, so it always resolves.
    const [ink] = useCSSVariable(["--color-fr-brand-ink"]) as [string];
    return (
        <OriStep
            action={{ label: t("common.continue"), onPress: () => router.push("/onboarding/money") }}
            body={t("onboarding.ori.subscriptions.body")}
            progress={oriProgress("subscriptions")}
            staggered
            title={t("onboarding.ori.subscriptions.title")}
            tone="brand"
        >
            <ScrollView
                alwaysBounceVertical={false}
                className="-mx-6 flex-1"
                contentContainerClassName="grow justify-center px-6 pb-2"
            >
                <View className="items-end pr-2" style={{ marginBottom: -26, zIndex: 1 }}>
                    <OriScene scene="subscriptions" width={ORI_WIDTH} />
                </View>
                <View className="bg-fr-on-brand rounded-[24px] px-5 pt-7 pb-2">
                    {CHARGES.map(({ icon, name }, index) => (
                        <Animated.View
                            className={cn(
                                "flex-row items-center gap-3 py-3.5",
                                largeText && "flex-wrap",
                                index > 0 && "border-t border-black/10"
                            )}
                            entering={riseEntering(4 + index * 2, reduced, reopening)}
                            key={name}
                        >
                            <CategoryIcon color={ink} name={icon} size={22} />
                            <Text
                                className={cn("font-sans-semibold text-body text-fr-brand-ink", !largeText && "flex-1")}
                            >
                                {t(name)}
                            </Text>
                            <View className="bg-fr-marker rounded-md px-2 py-1">
                                <Text className="font-sans-semibold text-footnote text-fr-brand-ink">
                                    {t("onboarding.ori.subscriptions.monthly")}
                                </Text>
                            </View>
                        </Animated.View>
                    ))}
                </View>
            </ScrollView>
        </OriStep>
    );
}
