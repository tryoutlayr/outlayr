import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import * as Cause from "effect/Cause";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { LinearTransition, useReducedMotion } from "react-native-reanimated";
import type { CSSAnimationProperties } from "react-native-reanimated";
import { useCSSVariable } from "uniwind";

import { FirstRun } from "@/components/first-run";
import { FirstRunCheck } from "@/components/first-run-check";
import { Entrance } from "@/components/first-run-entrance";
import { riseMotion } from "@/components/first-run-motion";
import { settingsIcon } from "@/components/settings/settings-icons";
import type { SettingsIconName } from "@/components/settings/settings-icons";
import { Text } from "@/components/text";
import { useDatabase } from "@/contexts/local-data-context";
import { useMeta } from "@/data/app-meta";
import type { MoneyGoal } from "@/domain/money-goal";
import type { OnboardingArm } from "@/domain/onboarding-arm";
import { nextAfterGoal } from "@/domain/onboarding-steps";
import type { TranslationKey } from "@/i18n/catalog";
import { useTranslation } from "@/i18n/context";
import { useHaptics } from "@/lib/use-haptics";
import { SILENT } from "@/state/atom-command";
import { setMoneyGoalCommand } from "@/state/onboarding-commands";
import { useAtomAction } from "@/state/use-atom-action";
import { EASE_OUT, EASE_OUT_CSS } from "@/theme/motion";

import { LiveReceipt } from "./live-receipt";
import { STEP_PROGRESS } from "./progress";
import { GOAL_VALUE } from "./receipt-parts";
import { holdExistingForSignIn } from "./scan-sign-in";

interface GoalRow {
    answer: TranslationKey;
    icon: SettingsIconName;
    label: TranslationKey;
    value: MoneyGoal;
}

export const GOALS: readonly GoalRow[] = [
    {
        answer: "onboarding.goal.answer.track",
        icon: "ChartBarIncreasing",
        label: "onboarding.goal.option.track",
        value: "track",
    },
    {
        answer: "onboarding.goal.answer.spendLess",
        icon: "Wallet01",
        label: "onboarding.goal.option.spendLess",
        value: "spendLess",
    },
    {
        answer: "onboarding.goal.answer.save",
        icon: "Coins01",
        label: "onboarding.goal.option.save",
        value: "save",
    },
    {
        answer: "onboarding.goal.answer.payDebt",
        icon: "CreditCard",
        label: "onboarding.goal.option.payDebt",
        value: "payDebt",
    },
];

const ROW_MOVE = LinearTransition.duration(220).easing(EASE_OUT);
const ANSWER_RISE = {
    animationDelay: 200,
    animationDuration: 350,
    animationFillMode: "backwards",
    animationName: {
        from: { opacity: 0, transform: [{ translateY: 6 }] },
        to: { opacity: 1, transform: [{ translateY: 0 }] },
    },
    animationTimingFunction: EASE_OUT_CSS,
} satisfies CSSAnimationProperties;

export function useChooseGoal(editing: boolean, arm: OnboardingArm) {
    const db = useDatabase();
    const router = useRouter();
    const choosing = useRef(false);
    useFocusEffect(() => {
        choosing.current = false;
    });

    const chooseGoal = useAtomAction(
        setMoneyGoalCommand,
        {
            onFailure: (cause) => {
                console.error("Saving the onboarding goal failed", Cause.squash(cause));
                choosing.current = false;
            },
            onSuccess: () => {
                if (editing) {
                    router.back();
                    return;
                }
                router.push(nextAfterGoal(arm));
            },
        },
        SILENT
    );

    return (goal: MoneyGoal) => {
        if (!choosing.current) {
            choosing.current = true;
            chooseGoal({ db, goal, source: "onboarding" });
        }
    };
}

export function WelcomeGoals() {
    const t = useTranslation();
    const haptics = useHaptics();
    const choose = useChooseGoal(false, "short");
    // SAFETY: both tokens are defined in both colour schemes.
    const [ink, muted] = useCSSVariable(["--color-fr-ink", "--color-fr-muted"]) as [string, string];
    return (
        <ScrollView alwaysBounceVertical={false} className="flex-1" contentContainerClassName="grow justify-center">
            <Text className="font-sans-medium text-body text-fr-ink pb-3">{t("onboarding.welcome.goal")}</Text>
            <View className="border-fr-rule border-t">
                {GOALS.map((goal) => (
                    <Pressable
                        accessibilityRole="button"
                        className="border-fr-rule flex-row items-center gap-3 border-b py-3.5 active:opacity-60"
                        key={goal.value}
                        onPress={() => {
                            holdExistingForSignIn(false);
                            haptics("selection");
                            choose(goal.value);
                        }}
                    >
                        <HugeiconsIcon icon={settingsIcon(goal.icon)} color={ink} size={22} />
                        <Text className="text-body text-fr-ink flex-1">{t(goal.label)}</Text>
                        <HugeiconsIcon icon={ArrowRight01Icon} color={muted} size={18} />
                    </Pressable>
                ))}
            </View>
        </ScrollView>
    );
}

export function OnboardingGoal() {
    const db = useDatabase();
    const t = useTranslation();
    const haptics = useHaptics();
    const reduced = useReducedMotion();
    const stored = useMeta(db, "moneyGoal");
    const { edit } = useLocalSearchParams<{ edit?: string }>();
    const editing = edit === "1";
    const [picked, setPicked] = useState<MoneyGoal | null>(stored);
    const [hop, setHop] = useState(0);
    const choose = useChooseGoal(editing, "current");
    // SAFETY: declared in global.css for both schemes, so it always resolves.
    const [ink] = useCSSVariable(["--color-fr-ink"]) as [string];

    const pick = (goal: MoneyGoal) => {
        setPicked(goal);
        setHop((count) => count + 1);
        haptics("selection");
    };

    const next = () => {
        if (picked !== null) {
            choose(picked);
        }
    };

    const pose = picked === null ? "thinking" : "happy";
    const liveGoal = picked === null ? "" : t(GOAL_VALUE[picked]);

    return (
        <FirstRun
            action={{ disabled: picked === null, label: t("common.continue"), onPress: next }}
            aside={<LiveReceipt live={{ value: liveGoal }} ori={{ hop, pose }} through="goal" />}
            layout="stage"
            ori={{ hop, pose }}
            progress={STEP_PROGRESS.goal}
            staggered
            title={t("onboarding.goal.title")}
        >
            <ScrollView alwaysBounceVertical={false} className="shrink grow-0">
                <View className="border-fr-rule border-t">
                    {GOALS.map((goal, index) => {
                        const selected = picked === goal.value;
                        return (
                            <Entrance
                                motion={riseMotion(2 + index)}
                                key={goal.value}
                                layout={reduced ? undefined : ROW_MOVE}
                            >
                                <Pressable
                                    accessibilityRole="radio"
                                    accessibilityState={{ checked: selected }}
                                    className="border-fr-rule flex-row items-center gap-3 border-b py-3.5 active:opacity-60"
                                    onPress={() => pick(goal.value)}
                                >
                                    <View className="w-6 items-center">
                                        <HugeiconsIcon icon={settingsIcon(goal.icon)} color={ink} size={22} />
                                    </View>
                                    <View className="flex-1">
                                        <Text className="text-body text-fr-ink">{t(goal.label)}</Text>
                                        {selected ? (
                                            <Entrance motion={ANSWER_RISE}>
                                                <Text className="text-footnote text-fr-muted pt-0.5 leading-snug">
                                                    {t(goal.answer)}
                                                </Text>
                                            </Entrance>
                                        ) : null}
                                    </View>
                                    <FirstRunCheck checked={selected} variant="radio" />
                                </Pressable>
                            </Entrance>
                        );
                    })}
                </View>
            </ScrollView>
        </FirstRun>
    );
}
