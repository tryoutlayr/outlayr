import ArrowLeft01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowLeft01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { Stack, useIsFocused, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import type { ReactNode } from "react";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import Animated, {
    LayoutAnimationConfig,
    useAnimatedStyle,
    useReducedMotion,
    useSharedValue,
    withTiming,
} from "react-native-reanimated";
import { useCSSVariable } from "uniwind";

import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useTranslation } from "@/i18n/context";
import { useOnMount } from "@/lib/lifecycle";
import { useReopened } from "@/state/onboarding-reopen";
import { EASE_OUT } from "@/theme/motion";
import { useIsDark } from "@/theme/use-is-dark";

import { riseEntering } from "../first-run-motion";
import { ErrorLine, Footer, InkButton, SHORT_SCREEN_HEIGHT } from "../first-run-parts";
import type { FirstRunProps, FirstRunTone } from "../first-run-parts";
import { Text } from "../text";
import { cn } from "../tw";
import { MarkedTitle } from "./marked-title";

const COLUMN_MAX_WIDTH = 560;
const BAR_MS = 480;

// Every step draws its own bar, so each one starts where the last one stopped and the run reads as one line.
let barShown = 0;

function ProgressBar({ tone, value }: { tone: FirstRunTone; value: number }) {
    const reduced = useReducedMotion();
    const reopened = useReopened();
    const fill = useSharedValue(reduced || reopened ? value : barShown);
    useOnMount(() => {
        barShown = value;
        if (!reduced && !reopened) {
            fill.set(withTiming(value, { duration: BAR_MS, easing: EASE_OUT }));
        }
    });
    const fillStyle = useAnimatedStyle(() => ({ width: `${fill.get() * 100}%` }));
    return (
        <View
            accessibilityRole="progressbar"
            accessibilityValue={{ max: 100, min: 0, now: Math.round(value * 100) }}
            className={cn("h-2 flex-1 overflow-hidden rounded-full", tone === "brand" ? "bg-black/20" : "bg-fr-rule")}
        >
            <Animated.View
                className={cn("h-full rounded-full", tone === "brand" ? "bg-fr-marker" : "bg-fr-brand")}
                style={fillStyle}
            />
        </View>
    );
}

function StepHeader({ progress, tone }: { progress: number; tone: FirstRunTone }) {
    const router = useRouter();
    const t = useTranslation();
    // SAFETY: both are declared in global.css for both schemes, so they always resolve.
    const [ink, onBrand] = useCSSVariable(["--color-fr-ink", "--color-fr-on-brand"]) as [string, string];
    return (
        <View className="h-11 flex-row items-center gap-3">
            <Pressable
                accessibilityLabel={t("common.back")}
                accessibilityRole="button"
                className="-ml-2.5 size-11 items-center justify-center active:opacity-60"
                // Asked on press: while a pushed step first renders, the router still reports the screen before it.
                onPress={() => (router.canGoBack() ? router.back() : router.replace("/onboarding"))}
            >
                <HugeiconsIcon
                    color={tone === "brand" ? onBrand : ink}
                    icon={ArrowLeft01Icon}
                    size={26}
                    strokeWidth={2.4}
                />
            </Pressable>
            <ProgressBar tone={tone} value={progress} />
        </View>
    );
}

export type OriStepProps = Omit<FirstRunProps, "aside" | "coverLine" | "layout" | "ori"> & {
    /** Holds the button's room while the step is still working, so its arrival moves nothing. */
    actionHidden?: boolean;
    tone?: FirstRunTone;
};

/** The Ori first run's step: the bar at the top edge, a marked headline, and one ground that alternates per step. */
export function OriStep({
    action,
    actionHidden,
    body,
    children,
    error,
    footerHidden = false,
    footnote,
    links,
    progress,
    skip,
    staggered = false,
    title,
    tone = "ground",
}: OriStepProps) {
    const reduced = useReducedMotion();
    const reopened = useReopened();
    const dark = useIsDark();
    const focused = useIsFocused();
    const largeText = useAccessibilityTextSize();
    const { height } = useWindowDimensions();
    const compact = height < SHORT_SCREEN_HEIGHT;
    const brand = tone === "brand";

    const head =
        title === undefined ? null : (
            <View className={cn("gap-2", compact ? "pt-2 pb-4" : "pt-4 pb-6")}>
                <MarkedTitle compact={compact} key={title} title={title} tone={tone} />
                {body === undefined ? null : (
                    <Animated.View entering={riseEntering(1, reduced)}>
                        <Text className={cn("text-body leading-snug", brand ? "text-fr-on-brand" : "text-fr-muted")}>
                            {body}
                        </Text>
                    </Animated.View>
                )}
            </View>
        );
    const step = (
        <Animated.View className="flex-1" entering={staggered ? undefined : riseEntering(2, reduced)}>
            {children}
        </Animated.View>
    );
    const dock = (
        <View className={compact ? "pt-3" : "pt-4"}>
            {brand ? <BrandError error={error} /> : <ErrorLine compact error={error} />}
            {action ? (
                <Animated.View
                    aria-hidden={actionHidden}
                    className={cn(actionHidden && "pointer-events-none opacity-0")}
                    // Only a button that was held back arrives; elsewhere it is there from the first frame.
                    entering={actionHidden === false ? riseEntering(0, reduced) : undefined}
                    key={actionHidden ? "held" : "shown"}
                >
                    <InkButton action={action} tone={tone} />
                </Animated.View>
            ) : null}
            <Footer footerHidden={footerHidden} footnote={footnote} links={links} skip={skip} tone={tone} />
        </View>
    );

    return (
        <View className={cn("pt-safe flex-1", brand ? "bg-fr-brand" : "bg-fr-ground")}>
            <Stack.Screen options={{ headerShown: false }} />
            {focused ? <StatusBar style={brand || dark ? "light" : "dark"} /> : null}
            <View
                className={cn("w-full flex-1 self-center px-6 pt-2", compact ? "pb-safe-offset-3" : "pb-safe-offset-4")}
                style={{ maxWidth: COLUMN_MAX_WIDTH }}
            >
                {progress === undefined ? null : <StepHeader progress={progress} tone={tone} />}
                <LayoutAnimationConfig skipEntering={reopened}>
                    {largeText ? (
                        <ScrollView
                            alwaysBounceVertical={false}
                            className="-mx-6 flex-1"
                            contentContainerClassName="grow px-6"
                        >
                            {head}
                            {step}
                            {dock}
                        </ScrollView>
                    ) : (
                        <>
                            {head}
                            {step}
                            {dock}
                        </>
                    )}
                </LayoutAnimationConfig>
            </View>
        </View>
    );
}

function BrandError({ error }: { error: ReactNode }) {
    return error ? (
        <Text accessibilityLiveRegion="polite" className="text-fr-on-brand text-subtitle pb-2 text-center" role="alert">
            {error}
        </Text>
    ) : null;
}
