import { BUDGET_TYPE } from "@outlayr/money/budget-window";
import * as Cause from "effect/Cause";
import { useFocusEffect, useRouter } from "expo-router";
import type { Href } from "expo-router";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import type { CSSAnimationProperties } from "react-native-reanimated";

import { CategoryIcon } from "@/components/category-icon";
import { Entrance } from "@/components/first-run-entrance";
import { SHORT_SCREEN_HEIGHT } from "@/components/first-run-parts";
import { Ori } from "@/components/ori";
import { OriScene, SCENE_ASPECT } from "@/components/ori-step/ori-scene";
import { OriStep } from "@/components/ori-step/ori-step";
import { Text } from "@/components/text";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useGlobalCurrency, useMeta } from "@/data/app-meta";
import { useCategoriesByNamespace } from "@/data/categories";
import { formatAmount } from "@/domain/money";
import { monthIn } from "@/domain/onboarding-picks";
import { oriProgress } from "@/domain/onboarding-steps";
import { formatTimeOfDay, REMINDER_EVENING, reminderTime } from "@/domain/reminder";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useDailySpend } from "@/hooks/use-daily-spend";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useOnChange, useOnMount, useTimers } from "@/lib/lifecycle";
import { useHaptics } from "@/lib/use-haptics";
import { SILENT } from "@/state/atom-command";
import { saveOnboardingPlanCommand } from "@/state/onboarding-commands";
import { useReopened } from "@/state/onboarding-reopen";
import { useAtomAction } from "@/state/use-atom-action";
import { EASE_OUT_CSS } from "@/theme/motion";
import { useColors } from "@/theme/use-colors";

import { useFinishOnboarding } from "../finish";
import { useReceiptLines } from "../receipt-parts";

const FIRST_CARD_MS = 650;
const CARD_EVERY_MS = 480;
const READY_PAUSE_MS = 420;
const ORI_HEIGHT = 148;
const ORI_HEIGHT_SHORT = 96;
/** How far her feet reach over the first row, so she stands on the plan. */
const ORI_STANDS = 10;
const EVENING = reminderTime(REMINDER_EVENING, { hour: 20, minute: 0 });

const CARD_IN = {
    animationDuration: 420,
    animationFillMode: "backwards",
    animationName: {
        "0%": { opacity: 0, transform: [{ translateY: 26 }, { scale: 0.86 }] },
        "65%": { opacity: 1, transform: [{ translateY: -3 }, { scale: 1.03 }] },
        "100%": { opacity: 1, transform: [{ translateY: 0 }, { scale: 1 }] },
    },
    animationTimingFunction: EASE_OUT_CSS,
} satisfies CSSAnimationProperties;

interface PlanCard {
    /** Null when there is nothing to go back and change. */
    href: Href | null;
    label: string;
    mark?: ReactNode;
    value: string;
}

interface PlanSlotProps {
    card: PlanCard;
    onPress: () => void;
    shown: boolean;
    /** One column at accessibility text sizes, where two would cut the answers off. */
    wide: boolean;
}

function PlanSlot({ card, onPress, shown, wide }: PlanSlotProps) {
    const t = useTranslation();
    return (
        <View className="min-h-23" style={{ width: wide ? "100%" : "48.4%" }}>
            <View className="border-fr-on-brand absolute inset-0 rounded-[18px] border-2 border-dashed opacity-45" />
            {shown ? (
                <Entrance className="grow" motion={CARD_IN}>
                    <Pressable
                        accessibilityLabel={
                            card.href === null
                                ? `${card.label}, ${card.value}`
                                : `${t("onboarding.plan.edit", { line: card.label })}, ${card.value}`
                        }
                        accessibilityRole={card.href === null ? "text" : "button"}
                        className="bg-fr-on-brand grow justify-between gap-1.5 rounded-[18px] px-3.5 py-3 active:opacity-80"
                        disabled={card.href === null}
                        onPress={onPress}
                    >
                        <View className="flex-row justify-between gap-2">
                            <Text
                                className="text-footnote text-fr-brand-ink flex-1"
                                numberOfLines={wide ? undefined : 2}
                            >
                                {card.label}
                            </Text>
                            {card.mark}
                        </View>
                        <Text
                            className="font-sans-bold text-body text-fr-brand-ink leading-tight"
                            numberOfLines={wide ? undefined : 2}
                        >
                            {card.value}
                        </Text>
                    </Pressable>
                </Entrance>
            ) : null}
        </View>
    );
}

function usePlanCards(amount: number): readonly PlanCard[] {
    const db = useDatabase();
    const t = useTranslation();
    const colors = useColors();
    const { language } = useLanguage();
    const { use24Hour } = useDisplaySettings().state;
    const currency = useGlobalCurrency(db);
    const daily = useDailySpend(db, amount);
    const { goalValue, moneyValue } = useReceiptLines({ amount });
    const { priorities, reminder } = useMeta(db, "onboardingPicks");
    const categories = useCategoriesByNamespace(db, false);
    const watched = priorities.flatMap((id) => categories.filter((category) => category.id === id));

    return [
        { href: "/onboarding/goal?edit=1", label: t("onboarding.plan.goal"), value: goalValue },
        ...(watched.length === 0
            ? []
            : [
                  {
                      href: "/onboarding/priorities?edit=1",
                      label: t("onboarding.ori.plan.watching"),
                      mark: (
                          <View className="flex-row gap-1">
                              {watched.map((category) => (
                                  <CategoryIcon
                                      color={category.color ?? colors.foreground}
                                      key={category.id}
                                      name={category.icon}
                                      size={17}
                                  />
                              ))}
                          </View>
                      ),
                      value: watched.map((category) => category.name).join(", "),
                  } as const,
              ]),
        { href: "/onboarding/money?edit=1", label: t("onboarding.plan.money"), value: moneyValue },
        {
            href: "/onboarding/spend?edit=1",
            label: t(amount > 0 ? "onboarding.plan.perDay" : "onboarding.plan.spentToday"),
            value: formatAmount(amount > 0 ? daily.perDay : daily.spentToday, currency, false, language),
        },
        {
            href: null,
            label: t("onboarding.ori.plan.subscriptions"),
            value: t("onboarding.ori.plan.lookout"),
        },
        {
            href: "/onboarding/reminder?edit=1",
            label: t("onboarding.plan.reminder"),
            value: reminder ? formatTimeOfDay(EVENING, use24Hour, language) : t("common.off"),
        },
    ];
}

export function OriPlan() {
    const db = useDatabase();
    const router = useRouter();
    const t = useTranslation();
    const haptics = useHaptics();
    const reduced = useReducedMotion();
    const largeText = useAccessibilityTextSize();
    const { height } = useWindowDimensions();
    const picks = useMeta(db, "onboardingPicks");
    const amount = monthIn(picks, useGlobalCurrency(db));
    const cards = usePlanCards(amount);
    const { clearFailed, failed, finish } = useFinishOnboarding();
    // A plan the relaunch put back is the one the person already watched being built.
    const built = useReopened() || reduced;
    const [filled, setFilled] = useState(0);
    const [ready, setReady] = useState(built);
    const [busy, setBusy] = useState(false);
    const [saveFailed, setSaveFailed] = useState(false);
    const saving = useRef(false);
    const timers = useTimers();

    const settle = () => {
        timers.clear();
        setReady(true);
        haptics("success");
    };
    useOnMount(() => {
        if (built) {
            return;
        }
        for (const index of cards.keys()) {
            timers.after(FIRST_CARD_MS + index * CARD_EVERY_MS, () => {
                setFilled(index + 1);
                haptics("light");
            });
        }
        timers.after(FIRST_CARD_MS + (cards.length - 1) * CARD_EVERY_MS + READY_PAUSE_MS, settle);
    });

    useFocusEffect(() => {
        saving.current = false;
        setBusy(false);
        return () => {
            saving.current = false;
        };
    });
    const release = () => {
        saving.current = false;
        setBusy(false);
    };
    useOnChange([failed], ([message]) => {
        if (message) {
            release();
        }
    });

    const savePlan = useAtomAction(
        saveOnboardingPlanCommand,
        {
            onFailure: (cause) => {
                console.error("Saving the onboarding plan failed", Cause.squash(cause));
                release();
                setSaveFailed(true);
            },
            onSuccess: () => {
                // Leaving the screen while it saves calls the paywall off.
                if (saving.current) {
                    finish(amount);
                }
            },
        },
        SILENT
    );
    const open = () => {
        if (!ready || saving.current) {
            return;
        }
        clearFailed();
        setSaveFailed(false);
        saving.current = true;
        setBusy(true);
        savePlan({
            budget: amount > 0 ? { amount, type: BUDGET_TYPE.month } : null,
            db,
            reminder: picks.reminder ? REMINDER_EVENING : null,
        });
    };

    const oriHeight = height < SHORT_SCREEN_HEIGHT || largeText ? ORI_HEIGHT_SHORT : ORI_HEIGHT;
    return (
        <OriStep
            action={{
                disabled: busy,
                label: t("common.continue"),
                onPress: open,
            }}
            actionHidden={!ready}
            error={saveFailed ? t("onboarding.reveal.saveFailed") : failed}
            progress={oriProgress("plan")}
            staggered
            title={t(ready ? "onboarding.ori.plan.ready.title" : "onboarding.ori.plan.building.title")}
            tone="brand"
        >
            <ScrollView
                alwaysBounceVertical={false}
                className="-mx-6 flex-1"
                contentContainerClassName="grow justify-end px-6 pb-2"
            >
                <Pressable accessible={false} disabled={ready} onPress={settle}>
                    <View
                        className="items-center justify-end"
                        style={{ height: oriHeight, marginBottom: -ORI_STANDS, zIndex: 1 }}
                    >
                        {ready ? (
                            <OriScene delay={0} scene="celebrate" width={oriHeight * SCENE_ASPECT.celebrate} />
                        ) : (
                            <Ori pose="thinking" size={oriHeight * 0.72} />
                        )}
                    </View>
                    <View className="flex-row flex-wrap justify-between gap-y-2.5">
                        {cards.map((card, index) => (
                            <PlanSlot
                                card={card}
                                key={card.label}
                                onPress={() => {
                                    if (!ready) {
                                        settle();
                                        return;
                                    }
                                    if (card.href !== null && !saving.current) {
                                        router.push(card.href);
                                    }
                                }}
                                // Once built, every card shows: an edit from here can add one.
                                shown={ready || index < filled}
                                wide={largeText}
                            />
                        ))}
                    </View>
                </Pressable>
            </ScrollView>
        </OriStep>
    );
}
