import { useRouter } from "expo-router";
import { ScrollView, View } from "react-native";

import { Entrance } from "@/components/first-run-entrance";
import { riseMotion } from "@/components/first-run-motion";
import { OriScene } from "@/components/ori-step/ori-scene";
import { OriStep } from "@/components/ori-step/ori-step";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { oriProgress } from "@/domain/onboarding-steps";
import type { TranslationKey } from "@/i18n/catalog";
import { useTranslation } from "@/i18n/context";

const POINTS = [
    { body: "onboarding.ori.ai.fills.body", title: "onboarding.ori.ai.fills.title" },
    { body: "onboarding.ori.ai.asks.body", title: "onboarding.ori.ai.asks.title" },
    { body: "onboarding.ori.ai.keeps.body", title: "onboarding.ori.ai.keeps.title" },
] as const satisfies readonly { body: TranslationKey; title: TranslationKey }[];

const ORI_WIDTH = 164;

/** Says what the AI does before a step offers it. Consent itself is still asked by the sheet, at the first use. */
export function OriAi() {
    const router = useRouter();
    const t = useTranslation();
    return (
        <OriStep
            action={{ label: t("common.continue"), onPress: () => router.push("/onboarding/first-entry") }}
            progress={oriProgress("ai")}
            staggered
            title={t("onboarding.ori.ai.title")}
            tone="brand"
        >
            <ScrollView
                alwaysBounceVertical={false}
                className="-mx-6 flex-1"
                contentContainerClassName="grow justify-center px-6 pb-2"
            >
                <View className="items-start pl-2" style={{ marginBottom: -24, zIndex: 1 }}>
                    <OriScene scene="ai-glasses" width={ORI_WIDTH} />
                </View>
                <View className="bg-fr-on-brand rounded-[24px] px-5 pt-6 pb-2">
                    {POINTS.map(({ body, title }, index) => (
                        <Entrance
                            className={cn("gap-0.5 py-3.5", index > 0 && "border-t border-black/10")}
                            motion={riseMotion(4 + index * 2)}
                            key={title}
                        >
                            <Text className="font-sans-semibold text-body text-fr-brand-ink">{t(title)}</Text>
                            <Text className="text-subtitle text-fr-brand-ink leading-snug">{t(body)}</Text>
                        </Entrance>
                    ))}
                </View>
            </ScrollView>
        </OriStep>
    );
}
