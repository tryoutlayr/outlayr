import { useState } from "react";
import type { ReactNode } from "react";
import { View } from "react-native";
import Animated, {
    interpolate,
    useAnimatedReaction,
    useAnimatedStyle,
    useReducedMotion,
    useSharedValue,
    withDelay,
    withSequence,
    withTiming,
} from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";
import { scheduleOnRN } from "react-native-worklets";
import { useCSSVariable } from "uniwind";

import { EASE_OUT } from "@/components/first-run-motion";
import { Text } from "@/components/text";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useGlobalCurrency, useMeta } from "@/data/app-meta";
import { useNow } from "@/data/use-now";
import { formatTargetDate } from "@/domain/dates";
import { formatAmount } from "@/domain/money";
import { clampTimeOfDay, formatTimeOfDay, reminderTime } from "@/domain/reminder";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useOnMount } from "@/lib/lifecycle";
import { DashedRule, GOAL_VALUE, ReceiptRow, RECEIPT_SLOT_HEIGHT } from "@/screens/onboarding/receipt-parts";
import { useIsDark } from "@/theme/use-is-dark";

import { PAYWALL } from "./paywall-palette";

const SLIDE_MS = 380;
const SLIDE_FROM = -72;
const TEAR_DELAY_MS = 380;
const TEAR_MS = 240;
const FALL_MS = 260;
const PRINT_START_MS = 600;
const PRINT_STEP_MS = 180;
const PRINT_PAUSE_MS = 60;
const SETTLE_START_MS = 1260;
const SETTLE_MS = 360;
const TEAR_TILT = 2.5;
const SETTLE_TILT = -2;
const TEETH = 8;
const TOOTH_DEPTH = 8;

function tornBottomPath(): string {
    const width = 200;
    const step = width / TEETH;
    let path = `M0 0 H${width}`;
    for (let tooth = 0; tooth < TEETH; tooth += 1) {
        const edge = width - tooth * step;
        path += ` L${edge - step / 2} ${TOOTH_DEPTH} L${edge - step} 0`;
    }
    return `${path} Z`;
}

function tornTopPath(): string {
    const width = 200;
    const step = width / TEETH;
    let path = "M0 0";
    for (let tooth = 0; tooth < TEETH; tooth += 1) {
        const x = tooth * step;
        path += ` L${x + step / 2} ${TOOTH_DEPTH} L${x + step} 0`;
    }
    return `${path} L${width} ${TOOTH_DEPTH} L0 ${TOOTH_DEPTH} Z`;
}

const TORN_BOTTOM = tornBottomPath();
const TORN_TOP = tornTopPath();

function TornEdge({ paper, top }: { paper: string; top?: boolean }) {
    return (
        <Svg height={TOOTH_DEPTH} preserveAspectRatio="none" viewBox={`0 0 200 ${TOOTH_DEPTH}`} width="100%">
            <Path d={top ? TORN_TOP : TORN_BOTTOM} fill={paper} />
        </Svg>
    );
}

function PrintLine({ children, progress }: { children: ReactNode; progress: SharedValue<number> }) {
    const style = useAnimatedStyle(() => ({
        transform: [{ translateY: `${(1 - progress.get()) * 100}%` }],
    }));
    return (
        <View style={{ overflow: "hidden" }}>
            <Animated.View style={style}>{children}</Animated.View>
        </View>
    );
}

function ReceiptTitle() {
    const t = useTranslation();
    return (
        <Text
            accessibilityRole="header"
            className="font-sans-bold text-[28px] leading-[32px]"
            style={{ color: PAYWALL.ink, letterSpacing: -0.85, paddingBottom: 6 }}
        >
            {t("paywallReceipt.title")}
        </Text>
    );
}

/** The plan receipt carried into the paywall band, torn into Pro's terms. */
export function ReceiptBand({ amount }: { amount: number }) {
    const db = useDatabase();
    const t = useTranslation();
    const { language } = useLanguage();
    const { use24Hour } = useDisplaySettings().state;
    const currency = useGlobalCurrency(db);
    const goal = useMeta(db, "moneyGoal");
    const reminderChosen = useMeta(db, "reminderChosen");
    const reminderOption = useMeta(db, "notificationOption");
    const reminderHour = useMeta(db, "notificationHour");
    const reminderMinute = useMeta(db, "notificationMinute");
    const nowMs = useNow();
    const dark = useIsDark();
    const reduced = useReducedMotion();
    // SAFETY: both are declared in global.css for both schemes, so they always resolve.
    const [paper, ink] = useCSSVariable(["--color-fr-paper", "--color-fr-paper-ink"]) as [string, string];

    const [proOnly, setProOnly] = useState(reduced);
    const [planHeight, setPlanHeight] = useState(0);
    const [proHeight, setProHeight] = useState(0);

    const enter = useSharedValue(reduced ? 1 : 0);
    const tear = useSharedValue(reduced ? 1 : 0);
    const fall = useSharedValue(reduced ? 1 : 0);
    const printTitle = useSharedValue(reduced ? 1 : 0);
    const printRow1 = useSharedValue(reduced ? 1 : 0);
    const printRow2 = useSharedValue(reduced ? 1 : 0);
    const tilt = useSharedValue(reduced ? SETTLE_TILT : 0);

    useOnMount(() => {
        if (reduced) {
            return;
        }
        enter.set(withTiming(1, { duration: SLIDE_MS, easing: EASE_OUT }));
        tear.set(withDelay(TEAR_DELAY_MS, withTiming(1, { duration: TEAR_MS, easing: EASE_OUT })));
        fall.set(withDelay(TEAR_DELAY_MS, withTiming(1, { duration: FALL_MS, easing: EASE_OUT })));
        const print = (delayMs: number) =>
            withDelay(delayMs, withTiming(1, { duration: PRINT_STEP_MS, easing: EASE_OUT }));
        printTitle.set(print(PRINT_START_MS));
        printRow1.set(print(PRINT_START_MS + PRINT_STEP_MS + PRINT_PAUSE_MS));
        printRow2.set(print(PRINT_START_MS + 2 * (PRINT_STEP_MS + PRINT_PAUSE_MS)));
        tilt.set(
            withSequence(
                withDelay(TEAR_DELAY_MS, withTiming(TEAR_TILT, { duration: TEAR_MS, easing: EASE_OUT })),
                withDelay(
                    SETTLE_START_MS - (TEAR_DELAY_MS + TEAR_MS),
                    withTiming(SETTLE_TILT, { duration: SETTLE_MS, easing: EASE_OUT })
                )
            )
        );
    });

    useAnimatedReaction(
        () => fall.get() >= 0.999,
        (done) => {
            if (done) {
                scheduleOnRN(setProOnly, true);
            }
        }
    );

    const wrapperStyle = useAnimatedStyle(() => ({
        opacity: interpolate(enter.get(), [0, 0.35], [0, 1], "clamp"),
        transform: [{ translateY: interpolate(enter.get(), [0, 1], [SLIDE_FROM, 0]) }, { rotate: `${tilt.get()}deg` }],
    }));
    const slotStyle = useAnimatedStyle(() => ({ opacity: 1 - tear.get() }));
    const flatTopStyle = useAnimatedStyle(() => ({ opacity: 1 - tear.get() }));
    const planStyle = useAnimatedStyle(() => ({
        opacity: 1 - fall.get(),
        transform: [{ translateY: interpolate(fall.get(), [0, 1], [0, 14]) }],
    }));

    const goalValue = t(goal === null ? "onboarding.plan.goal.track" : GOAL_VALUE[goal]);
    const monthValue = amount > 0 ? formatAmount(amount, currency, amount % 1 !== 0, language) : null;
    const reminderValue = reminderChosen
        ? formatTimeOfDay(
              reminderTime(reminderOption, clampTimeOfDay(reminderHour, reminderMinute)),
              use24Hour,
              language
          )
        : null;
    const today = formatTargetDate(new Date(nowMs), language);
    const unlimited = t("paywallReceipt.unlimited");
    const shadow = dark
        ? undefined
        : {
              elevation: 2,
              shadowColor: "#000000",
              shadowOffset: { height: 6, width: 0 },
              shadowOpacity: 0.08,
              shadowRadius: 12,
          };

    return (
        <Animated.View style={[wrapperStyle, { width: "100%" }]}>
            <Animated.View
                pointerEvents="none"
                style={[
                    slotStyle,
                    {
                        backgroundColor: PAYWALL.ink,
                        borderRadius: RECEIPT_SLOT_HEIGHT / 2,
                        height: RECEIPT_SLOT_HEIGHT,
                        left: -6,
                        position: "absolute",
                        right: -6,
                        top: -RECEIPT_SLOT_HEIGHT,
                        zIndex: 2,
                    },
                ]}
            />
            <View style={shadow}>
                <TornEdge paper={paper} top />
                <Animated.View
                    pointerEvents="none"
                    style={[
                        flatTopStyle,
                        {
                            backgroundColor: paper,
                            height: TOOTH_DEPTH,
                            left: 0,
                            position: "absolute",
                            right: 0,
                            top: 0,
                            zIndex: 1,
                        },
                    ]}
                />
                <View className="bg-fr-paper px-4 pt-4 pb-1">
                    <View className="flex-row flex-wrap items-center justify-between">
                        <Text className="text-fr-paper-ink font-mono text-[13px] tracking-wide">
                            {t("paywallReceipt.header")}
                        </Text>
                        <Text className="text-fr-paper-ink font-mono text-[13px] uppercase">{today}</Text>
                    </View>
                    <View className="py-2">
                        <DashedRule ink={ink} />
                    </View>
                    <View style={{ minHeight: Math.max(planHeight, proHeight), position: "relative" }}>
                        <Animated.View
                            accessibilityElementsHidden={proOnly}
                            importantForAccessibility={proOnly ? "no-hide-descendants" : "auto"}
                            onLayout={({ nativeEvent: { layout } }) =>
                                setPlanHeight((prev) => (prev === layout.height ? prev : layout.height))
                            }
                            style={planStyle}
                        >
                            <ReceiptRow iconColor={ink} label={t("onboarding.plan.goal")} value={goalValue} />
                            {monthValue === null ? null : (
                                <ReceiptRow iconColor={ink} label={t("onboarding.plan.month")} value={monthValue} />
                            )}
                            {reminderValue === null ? null : (
                                <ReceiptRow
                                    iconColor={ink}
                                    label={t("onboarding.plan.reminder")}
                                    value={reminderValue}
                                />
                            )}
                        </Animated.View>
                        <Animated.View
                            accessibilityElementsHidden={!proOnly}
                            importantForAccessibility={proOnly ? "auto" : "no-hide-descendants"}
                            onLayout={({ nativeEvent: { layout } }) =>
                                setProHeight((prev) => (prev === layout.height ? prev : layout.height))
                            }
                            style={{ left: 0, position: "absolute", right: 0, top: 0 }}
                        >
                            <PrintLine progress={printTitle}>
                                <ReceiptTitle />
                            </PrintLine>
                            <PrintLine progress={printRow1}>
                                <ReceiptRow iconColor={ink} label={t("paywallReceipt.autolog")} value={unlimited} />
                            </PrintLine>
                            <PrintLine progress={printRow2}>
                                <ReceiptRow iconColor={ink} label={t("paywallReceipt.voice")} value={unlimited} />
                            </PrintLine>
                        </Animated.View>
                    </View>
                </View>
                <TornEdge paper={paper} />
            </View>
        </Animated.View>
    );
}
