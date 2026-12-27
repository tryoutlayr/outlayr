import ArrowDown01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowDown01Icon";
import DollarCircleIcon from "@hugeicons-pro/core-stroke-rounded/DollarCircleIcon";
import Mic01Icon from "@hugeicons-pro/core-stroke-rounded/Mic01Icon";
import MoreHorizontalIcon from "@hugeicons-pro/core-stroke-rounded/MoreHorizontalIcon";
import ScanIcon from "@hugeicons-pro/core-stroke-rounded/ScanIcon";
import Tag01Icon from "@hugeicons-pro/core-stroke-rounded/Tag01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { useRouter } from "expo-router";
import type { ReactNode } from "react";
import { Platform, Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ActionMenu } from "@/components/action-menu";
import { AmountNumpad } from "@/components/amount-numpad";
import { fittedHeroSize, HeroNumber } from "@/components/amount-text";
import { InlineFailure } from "@/components/form/inline-failure";
import { Ori } from "@/components/ori";
import { useSentenceShake } from "@/components/sentence/use-sentence-shake";
import { FontScaleCapContext, Text } from "@/components/text";
import { cn } from "@/components/tw";
import { DICTATE } from "@/components/use-log-add-button";
import { useKeypadMenu } from "@/components/use-log-add-menu";
import { useDatabase } from "@/contexts/local-data-context";
import { useAiConsent } from "@/data/settings";
import { useTransactionCount } from "@/data/transactions";
import { formatAmount } from "@/domain/money";
import { numpadToNumber } from "@/domain/numpad";
import { ORI_FROM_ADD } from "@/domain/ori-open";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useScreenSize } from "@/navigation/screen-frame";
import { useColors } from "@/theme/use-colors";

import type { StageStep } from "./stage/stage-steps";
import { useStageBack } from "./stage/use-stage-back";
import type { useMissingFlags } from "./use-missing-flags";

const ACTION_SIZE = 22;
const FIELD_SIZE = 19;
const FIGURE_SIZE = 46;
const ANDROID = Platform.OS === "android";
/** Any larger and the keys no longer fit above Save. */
const MAX_TEXT_SCALE = 1.5;
/** Four across, so a longer label breaks inside the word. */
const ACTION_TEXT_SCALE = 1.2;

function Action({
    icon,
    label,
    onPress,
    width,
}: {
    icon: ReactNode;
    label: string;
    onPress?: () => void;
    width?: number;
}) {
    const content = (
        <>
            <View className="h-7 justify-center">{icon}</View>
            <Text
                className="text-foreground font-sans-medium text-center text-[14px]"
                maxFontSizeMultiplier={ACTION_TEXT_SCALE}
            >
                {label}
            </Text>
        </>
    );
    const style = "min-h-16 items-center justify-center gap-1 py-1";
    return onPress ? (
        <Pressable
            accessibilityLabel={label}
            accessibilityRole="button"
            className={cn(style, "flex-1 active:opacity-60")}
            onPress={onPress}
        >
            {content}
        </Pressable>
    ) : (
        <View accessibilityLabel={label} accessibilityRole="button" className={style} style={{ width }}>
            {content}
        </View>
    );
}

function EntryActions({ onExpand }: { onExpand: () => void }) {
    const t = useTranslation();
    const router = useRouter();
    // Shown before consent is answered: her screen asks for it, along with sign-in and the paywall.
    const ori = useAiConsent(useDatabase()) !== "declined";
    const menu = useKeypadMenu(onExpand);
    const { foreground } = useColors();
    const { width } = useScreenSize();
    // Replacing the route lets the form's discard guard protect a draft, and leaves the Log under the capture.
    return (
        <View className="border-separator flex-row border-b pb-2">
            {ori ? (
                <Action
                    icon={<Ori pose="happy" size={ACTION_SIZE} />}
                    label={t("log.add.askOri")}
                    onPress={() => router.replace(ORI_FROM_ADD)}
                />
            ) : null}
            <Action
                icon={<HugeiconsIcon icon={ScanIcon} color={foreground} size={ACTION_SIZE} />}
                label={t("log.add.receipt")}
                onPress={() => router.replace("/transactions/scan")}
            />
            <Action
                icon={<HugeiconsIcon icon={Mic01Icon} color={foreground} size={ACTION_SIZE} />}
                label={t("log.add.dictate")}
                onPress={() => router.replace(DICTATE)}
            />
            <View className="flex-1">
                <ActionMenu items={menu} press="tap">
                    <Action
                        icon={<HugeiconsIcon icon={MoreHorizontalIcon} color={foreground} size={ACTION_SIZE} />}
                        label={t("log.add.keypadMore")}
                        // Android's menu shrinks to its content and ignores a percentage.
                        width={(width - 40) / (ori ? 4 : 3)}
                    />
                </ActionMenu>
            </View>
        </View>
    );
}

function Field({
    active,
    icon,
    label,
    onPress,
    value,
    flagged,
}: {
    active?: boolean;
    icon?: ReactNode;
    label: string;
    onPress: () => void;
    value?: string | null;
    flagged?: boolean;
}) {
    const { muted } = useColors();
    return (
        <Pressable
            accessibilityLabel={label}
            accessibilityRole="button"
            accessibilityState={{ expanded: active }}
            accessibilityValue={value ? { text: value } : undefined}
            className="min-h-12 max-w-full flex-row items-center gap-1.5 active:opacity-60"
            onPress={onPress}
        >
            {icon}
            <Text
                className={cn(
                    "font-sans-medium shrink",
                    icon ? "text-callout" : "text-body",
                    flagged ? "text-danger" : "text-foreground"
                )}
                numberOfLines={2}
            >
                {value ?? label}
            </Text>
            <HugeiconsIcon color={muted} icon={ArrowDown01Icon} size={14} />
        </Pressable>
    );
}

interface KeypadProps {
    account?: string;
    accountTile?: ReactNode;
    amount: string;
    busy: boolean;
    category: string | null;
    categoryTile?: ReactNode;
    code: string;
    failure: string | null;
    flags: ReturnType<typeof useMissingFlags>;
    income: boolean;
    minorUnits: number;
    onAmountChange: (value: string) => void;
    /** Every category, in the full form. */
    onBrowse: () => void;
    onExpand: () => void;
    onKindChange: () => void;
    onPick: (step: "account" | "amount" | "category") => void;
    onSave: () => void;
    picker: ReactNode;
    step: StageStep;
}

export function EntryKeypad({
    account,
    accountTile,
    amount,
    busy,
    category,
    categoryTile,
    code,
    failure,
    flags,
    income,
    minorUnits,
    onAmountChange,
    onBrowse,
    onExpand,
    onKindChange,
    onPick,
    onSave,
    picker,
    step,
}: KeypadProps) {
    const t = useTranslation();
    const { language } = useLanguage();
    const { bottom } = useSafeAreaInsets();
    const { width } = useScreenSize();
    const large = useAccessibilityTextSize();
    const reduced = useReducedMotion();
    const { foreground } = useColors();
    const first = useTransactionCount(useDatabase()) === 0;
    const figure = numpadToNumber(amount);
    const { fontScale } = useWindowDimensions();
    const beside = width - 40 - 128 * Math.min(fontScale, MAX_TEXT_SCALE);
    const stackAmount = large || fittedHeroSize(FIGURE_SIZE, figure, minorUnits, beside, fontScale, 0) < 16;
    const amountShake = useSentenceShake(flags.amount.shake);
    const categoryShake = useSentenceShake(flags.category.shake);
    const back = () => onPick("amount");
    useStageBack(picker ? back : undefined);
    const label = income ? t("log.add.saveIncome") : t(first ? "log.add.saveFirst" : "log.firstExpense.save");
    const disabled = busy || figure <= 0;

    return (
        <FontScaleCapContext value={MAX_TEXT_SCALE}>
            <View
                className="bg-background android:bg-m3-surface-container-low flex-1 px-5"
                style={{ paddingBottom: ANDROID ? bottom + 12 : Math.max(bottom, 12) }}
            >
                <View className="h-5 items-center justify-center">
                    {ANDROID ? <View className="bg-m3-outline-variant h-1 w-9 rounded-full" /> : null}
                </View>
                <ScrollView
                    className="flex-1"
                    contentContainerClassName="grow"
                    nestedScrollEnabled
                    showsVerticalScrollIndicator={false}
                >
                    <EntryActions onExpand={onExpand} />
                    <View
                        className={cn(
                            "min-h-20 justify-between pt-2",
                            stackAmount ? "items-start" : "flex-row items-center"
                        )}
                    >
                        <Field label={t(income ? "common.income" : "common.expense")} onPress={onKindChange} />
                        <Animated.View className="self-end" style={amountShake}>
                            <Pressable
                                accessibilityLabel={t("transaction.field.amount")}
                                accessibilityRole="button"
                                accessibilityValue={{ text: formatAmount(figure, code, true, language) }}
                                className="min-h-16 justify-center"
                                onPress={back}
                            >
                                <HeroNumber
                                    amount={figure}
                                    code={code}
                                    fitWidth={stackAmount ? width - 40 : beside}
                                    sign=""
                                    size={FIGURE_SIZE}
                                    still={reduced}
                                />
                            </Pressable>
                        </Animated.View>
                    </View>
                    <View className={cn("justify-between pb-2", large ? "items-start" : "flex-row gap-3")}>
                        <Animated.View className="shrink items-start" style={categoryShake}>
                            <Field
                                active={step === "category"}
                                flagged={flags.category.flagged}
                                icon={
                                    categoryTile ?? (
                                        <HugeiconsIcon color={foreground} icon={Tag01Icon} size={FIELD_SIZE} />
                                    )
                                }
                                label={t("transaction.field.category")}
                                onPress={() => onPick("category")}
                                value={category}
                            />
                        </Animated.View>
                        <View className="shrink">
                            <Field
                                active={step === "account"}
                                icon={
                                    accountTile ?? (
                                        <HugeiconsIcon color={foreground} icon={DollarCircleIcon} size={FIELD_SIZE} />
                                    )
                                }
                                label={t("transaction.field.account")}
                                onPress={() => onPick("account")}
                                value={account}
                            />
                        </View>
                    </View>
                    {picker ? (
                        <View className="grow gap-2">
                            {picker}
                            <View className="flex-row flex-wrap justify-center gap-x-8">
                                <Pressable
                                    accessibilityRole="button"
                                    className="min-h-12 items-center justify-center"
                                    onPress={back}
                                >
                                    <Text className="text-tint text-body font-sans-medium">{t("common.back")}</Text>
                                </Pressable>
                                {step === "category" ? (
                                    <Pressable
                                        accessibilityRole="button"
                                        className="min-h-12 items-center justify-center"
                                        onPress={onBrowse}
                                    >
                                        <Text className="text-tint text-body font-sans-medium">
                                            {t("transaction.category.all")}
                                        </Text>
                                    </Pressable>
                                ) : null}
                            </View>
                        </View>
                    ) : (
                        <AmountNumpad
                            code={code}
                            fill
                            minorUnits={minorUnits}
                            onChange={onAmountChange}
                            showDisplay={false}
                            value={amount}
                        />
                    )}
                </ScrollView>
                <View className="pt-3">
                    <InlineFailure message={failure} />
                    <Pressable
                        accessibilityLabel={label}
                        accessibilityRole="button"
                        accessibilityState={{ busy, disabled }}
                        className={cn(
                            "min-h-12 items-center justify-center rounded-full px-4 py-2 active:opacity-80",
                            disabled
                                ? "bg-surface-secondary android:bg-m3-surface-container-highest"
                                : "bg-accent android:bg-m3-primary"
                        )}
                        disabled={disabled}
                        onPress={onSave}
                    >
                        <Text
                            className={cn(
                                "text-callout font-sans-medium text-center",
                                disabled
                                    ? "text-muted android:text-m3-on-surface-variant"
                                    : "text-accent-foreground android:text-m3-on-primary"
                            )}
                        >
                            {label}
                        </Text>
                    </Pressable>
                </View>
            </View>
        </FontScaleCapContext>
    );
}
