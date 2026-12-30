import { useIsFocused } from "expo-router";
import { StatusBar } from "expo-status-bar";
import type { ReactNode } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";

import { riseEntering } from "@/components/first-run-motion";
import { Footer, InkButton } from "@/components/first-run-parts";
import type { FirstRunAction, FirstRunLink } from "@/components/first-run-parts";
import { MarkedTitle } from "@/components/ori-step/marked-title";
import { OriScene, SCENE_ASPECT } from "@/components/ori-step/ori-scene";
import { Text } from "@/components/text";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useTranslation } from "@/i18n/context";
import { useReopening } from "@/state/onboarding-reopen";

const COLUMN_MAX_WIDTH = 560;
const ORI_MAX_HEIGHT = 380;
/** How deep her feet land behind the panel, so she jumps out of it instead of standing on a line. */
const SINK = 18;

interface OriWelcomeProps {
    action: FirstRunAction;
    /** What the plan will say at the end, printed on the panel she jumps out of. */
    example: ReactNode;
    links: readonly FirstRunLink[];
}

export function OriWelcome({ action, example, links }: OriWelcomeProps) {
    const t = useTranslation();
    const reduced = useReducedMotion();
    const reopening = useReopening();
    const focused = useIsFocused();
    const largeText = useAccessibilityTextSize();
    const { height } = useWindowDimensions();
    const oriHeight = Math.min(ORI_MAX_HEIGHT, height * (largeText ? 0.2 : 0.4));

    return (
        <View className="bg-fr-brand flex-1">
            {focused ? <StatusBar style="light" /> : null}
            <ScrollView
                alwaysBounceVertical={false}
                className="flex-1"
                contentContainerClassName="pt-safe-offset-10 grow"
            >
                <View className="w-full grow self-center px-6" style={{ maxWidth: COLUMN_MAX_WIDTH }}>
                    <MarkedTitle className="pr-6" title={t("onboarding.ori.welcome.title")} tone="brand" />
                    <Animated.View entering={riseEntering(1, reduced, reopening)}>
                        <Text className="text-body text-fr-on-brand pt-3">{t("onboarding.welcome.body")}</Text>
                    </Animated.View>
                    <View className="grow items-center justify-end pt-6" style={{ marginBottom: -SINK }}>
                        <OriScene scene="welcome" width={oriHeight * SCENE_ASPECT.welcome} />
                    </View>
                </View>
            </ScrollView>
            <View className="bg-fr-ground pb-safe-offset-4 rounded-t-[32px] px-6 pt-6">
                <View className="w-full self-center" style={{ maxWidth: COLUMN_MAX_WIDTH }}>
                    {example === undefined ? null : <View className="pb-5">{example}</View>}
                    <InkButton action={action} />
                    <Footer footerHidden={false} links={links} />
                </View>
            </View>
        </View>
    );
}
