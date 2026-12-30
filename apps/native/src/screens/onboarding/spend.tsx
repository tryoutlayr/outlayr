import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";
import Animated, {
    FadeOut,
    useAnimatedStyle,
    useReducedMotion,
    useSharedValue,
    withTiming,
} from "react-native-reanimated";

import { AmountNumpad } from "@/components/amount-numpad";
import { FlowAmount } from "@/components/amount-text";
import { FIRST_RUN_KEYPAD, FirstRun, SHORT_SCREEN_HEIGHT, UnlessAside } from "@/components/first-run";
import { FADE_MS, riseEntering } from "@/components/first-run-motion";
import { Ori } from "@/components/ori";
import { Text } from "@/components/text";
import { useDatabase } from "@/contexts/local-data-context";
import { useGlobalCurrency } from "@/data/app-meta";
import { currencySymbol, formatAmount, minorUnitsFor, symbolPrefix } from "@/domain/money";
import { numberToNumpad, numpadToNumber } from "@/domain/numpad";
import { nextAfterSpend } from "@/domain/onboarding-steps";
import { useDailySpend } from "@/hooks/use-daily-spend";
import { useShortOnboarding } from "@/hooks/use-onboarding-arm";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useOnChange, useOnMount } from "@/lib/lifecycle";
import { trackOnboarding } from "@/lib/onboarding-events";
import { useReopened, useReopening } from "@/state/onboarding-reopen";
import { EASE_OUT } from "@/theme/motion";

import { LiveReceipt } from "./live-receipt";
import { SHORT_STEP_PROGRESS, STEP_PROGRESS } from "./progress";

const RULE_MS = 420;
const PER_DAY_HEIGHT = 64;

export function OnboardingSpend() {
    const db = useDatabase();
    const short = useShortOnboarding();
    const router = useRouter();
    const t = useTranslation();
    const { language } = useLanguage();
    const reduced = useReducedMotion();
    const reopening = useReopening();
    const currency = useGlobalCurrency(db);
    const { height } = useWindowDimensions();
    const {
        amount: rawAmount,
        currency: typedIn,
        edit,
    } = useLocalSearchParams<{ amount?: string; currency?: string; edit?: string }>();
    const editing = edit === "1";
    // A relaunch mounts this step from its params, in whatever the currency is by then.
    const [value, setValue] = useState(() =>
        numberToNumpad(
            numpadToNumber((typedIn ?? currency) === currency ? (rawAmount ?? "") : ""),
            minorUnitsFor(currency)
        )
    );
    // A figure typed in the old currency must not come back here after the plan changes it.
    useOnChange([currency], () => {
        setValue("");
    });
    const amount = numpadToNumber(value);
    const daily = useDailySpend(db, amount);
    const symbol = symbolPrefix(currencySymbol(currency));
    const roomForPerDay = height >= SHORT_SCREEN_HEIGHT;

    const reopened = useReopened();
    const draw = useSharedValue(reduced || reopened ? 1 : 0);
    useOnMount(() => {
        if (!reduced && !reopened) {
            draw.set(withTiming(1, { duration: RULE_MS, easing: EASE_OUT }));
        }
    });
    const ruleStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: draw.get() }] }));

    const next = (typed: number | null) => {
        if (editing) {
            router.dismissTo({
                params: typed === null || typed <= 0 ? {} : { amount: String(typed), currency },
                pathname: "/onboarding/plan",
            });
            return;
        }
        // The steps saved for a relaunch hold each route's params, and the figure is otherwise only in state here.
        const said = typed !== null && typed > 0;
        router.setParams({ amount: said ? String(typed) : undefined, currency: said ? currency : undefined });
        router.push(nextAfterSpend({ amount: typed, arm: short ? "short" : "current", currency }));
    };

    return (
        <FirstRun
            action={{ disabled: amount <= 0, label: t("common.continue"), onPress: () => next(amount) }}
            aside={
                <LiveReceipt
                    live={{ value: amount > 0 ? formatAmount(amount, currency, amount % 1 !== 0, language) : "" }}
                    ori={{ pose: "happy" }}
                    through="month"
                />
            }
            layout="plain"
            progress={short ? SHORT_STEP_PROGRESS.spend : STEP_PROGRESS.spend}
            skip={{
                label: t("onboarding.spend.skip"),
                onPress: () => {
                    trackOnboarding("onboarding_budget", { outcome: "skipped" });
                    next(null);
                },
            }}
            title={t("onboarding.spend.title")}
        >
            <ScrollView alwaysBounceVertical={false} className="flex-1" contentContainerClassName="grow gap-4">
                <View className="grow justify-center gap-4">
                    <View className="self-center">
                        <FlowAmount
                            amount={amount}
                            className="font-sans-semibold text-fr-ink text-[58px] leading-[64px] tracking-[-1.5px] tabular-nums"
                            code={currency}
                            prefix={symbol}
                            showCents={amount % 1 !== 0}
                            still
                        />
                        <Animated.View
                            className="bg-fr-vermilion h-0.5 self-stretch rounded-full"
                            style={[{ transformOrigin: "left" }, ruleStyle]}
                        />
                    </View>
                    {roomForPerDay ? (
                        <View className="justify-center" style={{ height: PER_DAY_HEIGHT }}>
                            {amount > 0 ? (
                                <Animated.View
                                    className="flex-row items-center justify-center gap-2"
                                    entering={riseEntering(0, reduced, reopening)}
                                    exiting={FadeOut.duration(FADE_MS)}
                                >
                                    <UnlessAside>
                                        <Ori pose="happy" size={PER_DAY_HEIGHT} />
                                    </UnlessAside>
                                    <View className="flex-row items-baseline gap-1.5">
                                        <FlowAmount
                                            amount={daily.perDay}
                                            className="font-sans-semibold text-fr-ink text-[22px] tabular-nums"
                                            code={currency}
                                            prefix={symbol}
                                            showCents={false}
                                            still={reduced}
                                        />
                                        <Text className="text-fr-muted text-subtitle">
                                            {t("onboarding.reveal.perDay")}
                                        </Text>
                                    </View>
                                </Animated.View>
                            ) : null}
                        </View>
                    ) : null}
                </View>
                <View className={FIRST_RUN_KEYPAD}>
                    <AmountNumpad
                        code={currency}
                        fill
                        minorUnits={minorUnitsFor(currency)}
                        onChange={setValue}
                        showDisplay={false}
                        value={value}
                    />
                </View>
            </ScrollView>
        </FirstRun>
    );
}
