import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { useState } from "react";
import type { ReactNode } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";
import type { LayoutRectangle } from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";
import { useCSSVariable } from "uniwind";

import { CategoryIcon } from "@/components/category-icon";
import { SHORT_SCREEN_HEIGHT } from "@/components/first-run";
import { Ori } from "@/components/ori";
import type { OriPose } from "@/components/ori";
import { valueEntering } from "@/components/sentence/sentence-motion";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import type { Category, CategoryWithChildren } from "@/data/categories-core";
import { flattenCategories } from "@/domain/category-choices";
import { amountDigits, amountParts, formatAmount, symbolPrefix } from "@/domain/money";
import { LARGEST_STANDARD_FONT_SCALE, useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useHaptics } from "@/lib/use-haptics";
import { useReopening } from "@/state/onboarding-reopen";
import { EASE_OUT_CSS } from "@/theme/motion";

export type EntryStep = "amount" | "category";

const RULE_HEIGHT = 2;
const SLIDE_MS = 220;
const TAB_SLOP = { bottom: 4, left: 6, right: 6, top: 4 };
/** Below this, two ordinary names and Other only fit in smaller type. */
export const ROOMY_WIDTH = 390;

interface OriEntryHeadProps {
    categories: readonly CategoryWithChildren[];
    category: Category | null;
    currency: string;
    dayLabel: string;
    figure: number;
    hop: number;
    onCategory: (id: string) => void;
    onDay: () => void;
    onStep: (step: EntryStep) => void;
    pose: OriPose;
    /** The category a scan or a dictated entry came back with. */
    returnedId: string | null;
    shortcuts: readonly Category[];
    step: EntryStep;
}

/** What they paid for, how much and which day, each one tap away. */
export function OriEntryHead({
    categories,
    category,
    currency,
    dayLabel,
    figure,
    hop,
    onCategory,
    onDay,
    onStep,
    pose,
    returnedId,
    shortcuts,
    step,
}: OriEntryHeadProps) {
    const t = useTranslation();
    const { language } = useLanguage();
    const { height } = useWindowDimensions();
    const largeText = useAccessibilityTextSize();
    const haptics = useHaptics();
    const reopening = useReopening();
    const short = height < SHORT_SCREEN_HEIGHT;
    const oriSize = short ? 34 : 80;
    const parts = amountParts(figure, currency, true, language);

    return (
        <>
            <CategoryTabs
                categories={categories}
                category={category}
                onCategory={onCategory}
                onOther={() => onStep(step === "category" ? "amount" : "category")}
                otherOpen={step === "category"}
                returnedId={returnedId}
                shortcuts={shortcuts}
            />
            <View className={cn("flex-row items-end gap-4", largeText && "flex-wrap")}>
                {/* Her bulb stands above the row, or the keypad would move down as the first digit lands. */}
                <View className="justify-end" style={{ height: oriSize }}>
                    <Ori hop={hop} pose={pose} size={oriSize} />
                </View>
                <View className="flex-1 items-start">
                    <Pressable
                        accessibilityLabel={t("transaction.field.amount")}
                        accessibilityRole="button"
                        accessibilityValue={{ text: formatAmount(figure, currency, true, language) }}
                        className={cn(
                            "max-w-full justify-center border-b-2",
                            short ? "h-11" : "h-16",
                            step === "amount" ? "border-fr-vermilion" : "border-fr-rule"
                        )}
                        onPress={() => onStep("amount")}
                    >
                        <Text
                            adjustsFontSizeToFit
                            className={cn(
                                "font-sans-bold text-fr-vermilion tracking-tight",
                                short ? "text-[32px]" : "text-[46px]"
                            )}
                            maxFontSizeMultiplier={1}
                            minimumFontScale={0.35}
                            numberOfLines={1}
                        >
                            <Text className={cn("font-sans-semibold", short ? "text-[18px]" : "text-[25px]")}>
                                {symbolPrefix(parts.symbol)}
                            </Text>
                            {amountDigits(parts)}
                        </Text>
                    </Pressable>
                </View>
                <Pressable
                    accessibilityLabel={t("transaction.field.date")}
                    accessibilityRole="button"
                    accessibilityValue={{ text: dayLabel }}
                    className="border-fr-ink min-h-11 max-w-2/5 min-w-11 items-center justify-end border-b pb-1.5 active:opacity-60"
                    hitSlop={8}
                    onPress={() => {
                        haptics("selection");
                        onDay();
                    }}
                >
                    <Animated.View entering={reopening ? undefined : valueEntering()} key={dayLabel}>
                        <Text
                            adjustsFontSizeToFit
                            className="font-sans-semibold text-fr-ink text-[20px]"
                            maxFontSizeMultiplier={LARGEST_STANDARD_FONT_SCALE}
                            minimumFontScale={0.6}
                            numberOfLines={1}
                        >
                            {dayLabel}
                        </Text>
                    </Animated.View>
                </Pressable>
            </View>
        </>
    );
}

interface CategoryTabsProps extends Pick<
    OriEntryHeadProps,
    "categories" | "category" | "onCategory" | "returnedId" | "shortcuts"
> {
    onOther: () => void;
    otherOpen: boolean;
}

function CategoryTabs({
    categories,
    category,
    onCategory,
    onOther,
    otherOpen,
    returnedId,
    shortcuts,
}: CategoryTabsProps) {
    const t = useTranslation();
    const haptics = useHaptics();
    const reduced = useReducedMotion();
    const largeText = useAccessibilityTextSize();
    const { height, width } = useWindowDimensions();
    const tall = height < SHORT_SCREEN_HEIGHT ? "h-9" : "h-11";
    const face = width < ROOMY_WIDTH ? "font-sans-semibold text-[15px]" : "font-sans-semibold text-body";
    const [otherId, setOtherId] = useState(returnedId);
    const [frames, setFrames] = useState<Partial<Record<number, LayoutRectangle>>>({});
    // SAFETY: both are declared in global.css for both schemes, so they always resolve.
    const [ink, vermilion] = useCSSVariable(["--color-fr-ink", "--color-fr-vermilion"]) as [string, string];

    const isShortcut = (id: string) => shortcuts.some((shortcut) => shortcut.id === id);
    if (category !== null && category.id !== otherId && !isShortcut(category.id)) {
        setOtherId(category.id);
    }
    // One picked behind Other takes the second place, and stays there when they go back to the first.
    const other = flattenCategories(categories).find((choice) => choice.category.id === otherId)?.category;
    const shown = other === undefined || isShortcut(other.id) ? shortcuts : [...shortcuts.slice(0, 1), other];
    const frame = frames[shown.findIndex(({ id }) => id === category?.id)];

    return (
        <View
            className={cn(
                "border-fr-rule border-b",
                largeText ? "items-start" : "flex-row items-center justify-between gap-3"
            )}
        >
            {shown.map((choice, index) => {
                const selected = choice.id === category?.id;
                return (
                    <Tab
                        // By place, not by category, so the rule slides on when the second one changes.
                        key={index}
                        face={face}
                        tall={tall}
                        label={choice.name ?? ""}
                        leading={
                            <CategoryIcon
                                color={selected ? vermilion : ink}
                                name={choice.icon}
                                size={20}
                                type="stroke"
                            />
                        }
                        onLayout={(next) => setFrames((current) => ({ ...current, [index]: next }))}
                        onPress={() => {
                            haptics("selection");
                            onCategory(choice.id);
                        }}
                        selected={selected}
                    />
                );
            })}
            <Pressable
                accessibilityHint={t("transaction.field.category")}
                accessibilityRole="button"
                accessibilityState={{ expanded: otherOpen }}
                className={cn("shrink-0 flex-row items-center gap-1 active:opacity-60", tall)}
                hitSlop={TAB_SLOP}
                onPress={onOther}
            >
                <Text className={cn(face, "text-fr-ink")}>{t("onboarding.firstEntry.other")}</Text>
                <Animated.View
                    style={{
                        transform: [{ rotate: otherOpen ? "90deg" : "0deg" }],
                        transitionDuration: reduced ? 0 : SLIDE_MS,
                        transitionProperty: "transform",
                        transitionTimingFunction: EASE_OUT_CSS,
                    }}
                >
                    <HugeiconsIcon color={ink} icon={ArrowRight01Icon} size={18} strokeWidth={2} />
                </Animated.View>
            </Pressable>
            {frame ? (
                <Animated.View
                    className="bg-fr-vermilion absolute"
                    pointerEvents="none"
                    style={{
                        height: RULE_HEIGHT,
                        left: frame.x,
                        top: frame.y + frame.height - RULE_HEIGHT + 1,
                        transitionDuration: reduced ? 0 : SLIDE_MS,
                        transitionProperty: ["left", "top", "width"],
                        transitionTimingFunction: EASE_OUT_CSS,
                        width: frame.width,
                    }}
                />
            ) : null}
        </View>
    );
}

function Tab({
    face,
    label,
    leading,
    onLayout,
    onPress,
    selected,
    tall,
}: {
    face: string;
    label: string;
    leading: ReactNode;
    onLayout: (frame: LayoutRectangle) => void;
    onPress: () => void;
    selected: boolean;
    tall: string;
}) {
    return (
        <Pressable
            accessibilityLabel={label}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            className={cn("shrink flex-row items-center gap-1.5 active:opacity-60", tall)}
            hitSlop={TAB_SLOP}
            onLayout={({ nativeEvent }) => onLayout(nativeEvent.layout)}
            onPress={onPress}
        >
            {leading}
            <Text
                adjustsFontSizeToFit
                className={cn(face, "shrink", selected ? "text-fr-vermilion" : "text-fr-ink")}
                minimumFontScale={0.85}
                numberOfLines={1}
            >
                {label}
            </Text>
        </Pressable>
    );
}
