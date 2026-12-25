import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import { HeaderHeightContext } from "expo-router/react-navigation";
import { use, useState } from "react";
import { Platform, Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useDatabase } from "@/contexts/local-data-context";
import { useGlobalCurrency } from "@/data/app-meta";
import { useCategoriesByNamespace } from "@/data/categories";
import type { Category } from "@/data/categories-core";
import { useLedgerZone } from "@/data/ledger-zone";
import { useNow } from "@/data/use-now";
import { formatRelativeDay } from "@/domain/dates";
import { sameTimeOnDay } from "@/domain/local-day";
import { formatAmount, minorUnitsFor } from "@/domain/money";
import { LARGEST_STANDARD_FONT_SCALE, useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useFirstEntryDraft } from "@/hooks/use-first-entry-draft";
import { useLanguage, useTranslation } from "@/i18n/context";
import { InTabContext } from "@/navigation/tab-bar";
import { useColors } from "@/theme/use-colors";

import { AmountNumpad } from "./amount-numpad";
import { AmountsHiddenContext, HeroNumber } from "./amount-text";
import { CategoryIcon } from "./category-icon";
import { Text } from "./text";
import { StepCategory } from "./transaction-form/stage/step-category";
import { StepDate } from "./transaction-form/stage/step-date";
import { StepWhen } from "./transaction-form/stage/step-when";
import { cn } from "./tw";

const SHORT_SCREEN_HEIGHT = 700;

interface FirstExpenseComposerProps {
    onSaved: () => void;
    onSecondary: () => void;
    secondaryLabel: string;
    title: string;
}

export function FirstExpenseComposer({ onSaved, onSecondary, secondaryLabel, title }: FirstExpenseComposerProps) {
    const db = useDatabase();
    const zone = useLedgerZone(db);
    const t = useTranslation();
    const { language } = useLanguage();
    const insets = useSafeAreaInsets();
    const { height } = useWindowDimensions();
    const short = height < SHORT_SCREEN_HEIGHT;
    const nowMs = useNow();
    const currency = useGlobalCurrency(db);
    const categories = useCategoriesByNamespace(db, false);
    const [step, setStep] = useState<"amount" | "category" | "when" | "date">("amount");
    // Null follows the clock, so a composer left open overnight still files under the day it is saved.
    const [pickedDate, setPickedDate] = useState<Date | null>(null);
    const now = new Date(nowMs);
    const date = pickedDate ?? now;
    const { amount, category, failed, figure, ready, save, saving, setAmount, setPickedId } = useFirstEntryDraft({
        categories,
        currency,
        date: pickedDate ?? undefined,
        db,
        onSaved,
        source: "form",
    });

    const amountSize = short ? 42 : 56;
    const dateLabel = formatRelativeDay(date, now, language, zone);
    // The scroll view starts under the header: iOS tabs inset one behind it whatever its own setting says, and `grow`
    // would still fill the whole frame and push Save off the screen.
    const headerHeight = use(HeaderHeightContext) ?? 0;
    const topPad = (Platform.OS === "ios" ? headerHeight : 0) + (short ? 4 : 24);
    // Android tabs pad their screens by the system bar themselves.
    const bottomInset = use(InTabContext) && Platform.OS === "android" ? 0 : insets.bottom;
    const bottomPad = Math.max(bottomInset, short ? 8 : 12) + (short ? 0 : 8);

    const { addDays, startOfDay } = zonedCalendar(zone);
    const today = startOfDay(now);
    // Still for a whole day: a moving end rebuilds Material's calendar on its opening day and reports that as a pick.
    const endOfToday = new Date(addDays(today, 1).getTime() - 1);

    const pickDate = (picked: Date) => {
        setPickedDate(startOfDay(picked).getTime() >= today.getTime() ? null : sameTimeOnDay(picked, date, zone));
    };

    return (
        <View className="bg-background flex-1" style={{ paddingTop: topPad }}>
            <ScrollView
                className="flex-1"
                contentContainerClassName="grow"
                contentContainerStyle={{ paddingBottom: bottomPad }}
                keyboardShouldPersistTaps="handled"
            >
                <View className={cn("grow justify-between px-5", !short && "gap-4")}>
                    <View className={short ? "gap-2" : "gap-4"}>
                        <Text
                            accessibilityRole="header"
                            className={cn(
                                "font-sans-semibold text-foreground tracking-tight",
                                short ? "text-[22px] leading-[27px]" : "text-[26px] leading-[32px]"
                            )}
                            maxFontSizeMultiplier={LARGEST_STANDARD_FONT_SCALE}
                        >
                            {title}
                        </Text>
                        <AmountsHiddenContext value={false}>
                            <Pressable
                                accessibilityLabel={t("transaction.field.amount")}
                                accessibilityRole="button"
                                accessibilityValue={{ text: formatAmount(figure, currency, true, language) }}
                                accessible
                                className="flex-row items-center gap-1 self-start"
                                onPress={() => setStep("amount")}
                            >
                                <HeroNumber
                                    amount={figure}
                                    code={currency}
                                    showCents
                                    sign=""
                                    size={amountSize}
                                    toneClass="text-foreground font-sans-semibold"
                                />
                                {step === "amount" ? (
                                    <View
                                        className="bg-tint rounded-full"
                                        style={{ height: Math.round(amountSize * 0.78), width: 2.5 }}
                                    />
                                ) : null}
                            </Pressable>
                        </AmountsHiddenContext>
                        <EntryFacts
                            category={category}
                            dateLabel={dateLabel}
                            onCategory={() => setStep("category")}
                            onDate={() => setStep("when")}
                        />
                    </View>
                    <View
                        className={cn(
                            "grow",
                            short ? "py-2" : "py-3",
                            step === "amount" && "android:max-h-66 justify-center",
                            // Material's calendar needs a small phone's whole width, or it cuts Saturday off.
                            step === "date" && "android:-mx-5"
                        )}
                    >
                        {step === "amount" ? (
                            <AmountNumpad
                                code={currency}
                                fill
                                minorUnits={minorUnitsFor(currency)}
                                onChange={setAmount}
                                showDisplay={false}
                                value={amount}
                            />
                        ) : null}
                        {step === "category" ? (
                            <StepCategory
                                categories={categories}
                                onSelect={(next) => {
                                    setPickedId(next.id);
                                    setStep("amount");
                                }}
                                selectedId={category?.id ?? null}
                            />
                        ) : null}
                        {step === "when" ? (
                            <StepWhen
                                date={date}
                                now={now}
                                onPick={() => setStep("date")}
                                onSelect={(next) => {
                                    pickDate(next);
                                    setStep("amount");
                                }}
                                zone={zone}
                            />
                        ) : null}
                        {step === "date" ? (
                            <StepDate
                                date={date}
                                key={endOfToday.getTime()}
                                onChange={pickDate}
                                range={{ end: endOfToday }}
                                zone={zone}
                            />
                        ) : null}
                    </View>
                    <View className={short ? "gap-1" : "gap-2"}>
                        <Pressable
                            accessibilityLabel={t("log.firstExpense.save")}
                            accessibilityRole="button"
                            accessibilityState={{ busy: saving, disabled: !ready || saving }}
                            className="bg-accent min-h-12 items-center justify-center rounded-full px-4 py-2 active:opacity-80 disabled:opacity-50"
                            disabled={!ready || saving}
                            onPress={save}
                        >
                            <Text className="font-sans-semibold text-accent-foreground text-body text-center">
                                {t("log.firstExpense.save")}
                            </Text>
                        </Pressable>
                        {failed ? (
                            <Text
                                accessibilityLiveRegion="polite"
                                className="text-danger text-subtitle text-center leading-snug"
                                role="alert"
                            >
                                {t("transaction.save.failedBody")}
                            </Text>
                        ) : null}
                        <Pressable
                            accessibilityLabel={secondaryLabel}
                            accessibilityRole="button"
                            className="min-h-11 items-center justify-center px-4 active:opacity-60 disabled:opacity-50"
                            disabled={saving}
                            onPress={onSecondary}
                        >
                            <Text className="text-tint text-body font-sans-medium">{secondaryLabel}</Text>
                        </Pressable>
                    </View>
                </View>
            </ScrollView>
        </View>
    );
}

interface EntryFactsProps {
    category: Category | null;
    dateLabel: string;
    onCategory: () => void;
    onDate: () => void;
}

function EntryFacts({ category, dateLabel, onCategory, onDate }: EntryFactsProps) {
    const t = useTranslation();
    const colors = useColors();
    const stacked = useAccessibilityTextSize();
    return (
        <View className={cn("border-separator border-y", !stacked && "flex-row items-center justify-between")}>
            <Pressable
                accessibilityLabel={t("transaction.field.category")}
                accessibilityRole="button"
                accessibilityValue={{ text: category?.name ?? "" }}
                className={cn("min-h-11 flex-row items-center gap-2 py-2 pr-3 active:opacity-60", !stacked && "flex-1")}
                onPress={onCategory}
            >
                {category === null ? null : (
                    <CategoryIcon color={category.color ?? colors.foreground} name={category.icon} size={20} />
                )}
                <Text className="text-foreground text-body shrink" numberOfLines={1}>
                    {category?.name ?? ""}
                </Text>
                <HugeiconsIcon color={colors.muted} icon={ArrowRight01Icon} size={16} strokeWidth={2.2} />
            </Pressable>
            <Pressable
                accessibilityLabel={t("transaction.field.date")}
                accessibilityRole="button"
                accessibilityValue={{ text: dateLabel }}
                className={cn("min-h-11 flex-row items-center gap-1 py-2 active:opacity-60", !stacked && "pl-3")}
                onPress={onDate}
            >
                <Text className="text-foreground text-body" numberOfLines={1}>
                    {dateLabel}
                </Text>
                <HugeiconsIcon color={colors.muted} icon={ArrowRight01Icon} size={16} strokeWidth={2.2} />
            </Pressable>
        </View>
    );
}
