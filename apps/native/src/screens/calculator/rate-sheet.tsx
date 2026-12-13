import { BottomSheetModal, BottomSheetScrollView } from "@expo/ui/community/bottom-sheet";
import { Button } from "panelui-native/components/button";
import { useState } from "react";
import type { Ref } from "react";
import { Pressable, View, useWindowDimensions } from "react-native";

import { AmountNumpad } from "@/components/amount-numpad";
import { AppSymbol } from "@/components/app-symbol";
import { SheetGestureRoot } from "@/components/sheet-gesture-root";
import { SheetTitleBar } from "@/components/sheet-title-bar";
import { Text } from "@/components/text";
import { useSheetBottomPadding } from "@/components/use-sheet-insets";
import { formatDayMonth } from "@/domain/dates";
import { currencySymbol, numberLocale, symbolPrefix } from "@/domain/money";
import { numpadToNumber } from "@/domain/numpad";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useColors } from "@/theme/use-colors";

import { RATE_DECIMALS, rateTypeKey, rateValueText } from "./format";
import type { CalculatorRateType } from "./format";
import type { RateOption } from "./rates";

interface RateSheetProps {
    base: string;
    customRate: string | null;
    onApply: (choice: { customRate: string | null; type: CalculatorRateType }) => void;
    onClose: () => void;
    options: readonly RateOption[];
    quote: string;
    ref?: Ref<BottomSheetModal>;
    selected: CalculatorRateType;
    session: number;
}

export function RateSheet({
    base,
    customRate,
    onApply,
    onClose,
    options,
    quote,
    ref,
    selected,
    session,
}: RateSheetProps) {
    const colors = useColors();
    const sheetBottom = useSheetBottomPadding(24);

    return (
        <BottomSheetModal
            backgroundStyle={{ backgroundColor: colors.background }}
            enableDynamicSizing={false}
            enablePanDownToClose
            ref={ref}
            snapPoints={["100%"]}
        >
            <SheetGestureRoot fill>
                <View className="bg-background flex-1">
                    <RateSheetBody
                        base={base}
                        customRate={customRate}
                        key={session}
                        onApply={onApply}
                        onClose={onClose}
                        options={options}
                        quote={quote}
                        selected={selected}
                        sheetBottom={sheetBottom}
                    />
                </View>
            </SheetGestureRoot>
        </BottomSheetModal>
    );
}

function RateSheetBody({
    base,
    customRate,
    onApply,
    onClose,
    options,
    quote,
    selected,
    sheetBottom,
}: Omit<RateSheetProps, "ref" | "session"> & { sheetBottom: number }) {
    const t = useTranslation();
    const { language } = useLanguage();
    const colors = useColors();
    const compact = useWindowDimensions().height < 700;
    const [picked, setPicked] = useState<CalculatorRateType>(
        options.some((option) => option.type === selected && option.value !== null) ? selected : "custom"
    );
    const [customText, setCustomText] = useState(customRate ?? "");
    const customValue = numpadToNumber(customText);
    const pickedOption = options.find((option) => option.type === picked);
    const canApply = picked === "custom" ? customValue > 0 : (pickedOption?.value ?? null) !== null;

    const apply = () => {
        if (!canApply) {
            return;
        }
        onApply({ customRate: picked === "custom" ? customText.replace(/\.$/u, "") : customRate, type: picked });
        onClose();
    };

    return (
        <View className="flex-1">
            <SheetTitleBar onClose={onClose} title={t("calculator.rate.title")} />
            <BottomSheetScrollView
                contentContainerStyle={{ flexGrow: 1, paddingBottom: 6, paddingHorizontal: 20 }}
                showsVerticalScrollIndicator={false}
                style={{ flex: 1 }}
            >
                <View className="bg-surface overflow-hidden rounded-2xl">
                    {options.map(({ type, value, date }, index) => {
                        const disabled = type !== "custom" && value === null;
                        const active = picked === type;
                        const emptyValue = type === "custom" ? "" : t("calculator.rate.unavailable");
                        return (
                            <Pressable
                                accessibilityRole="radio"
                                testID={`calculator-rate-${type}`}
                                accessibilityState={{ checked: active, disabled }}
                                className={[
                                    "flex-row items-center gap-3 px-4 active:opacity-60",
                                    compact ? "py-2" : "py-3",
                                    index === 0 ? "" : "border-border border-t",
                                    disabled ? "opacity-45" : "",
                                ].join(" ")}
                                disabled={disabled}
                                key={type}
                                onPress={() => setPicked(type)}
                            >
                                <AppSymbol
                                    name={active ? "checkmark.circle.fill" : "circle"}
                                    size={21}
                                    tintColor={active ? colors.tint : colors.muted}
                                />
                                <View className="flex-1">
                                    <Text className="text-foreground font-sans-medium text-body">
                                        {t(rateTypeKey(type, base, quote))}
                                    </Text>
                                    {date === null ? null : (
                                        <Text className="text-muted text-caption">
                                            {formatDayMonth(date, language)}
                                        </Text>
                                    )}
                                </View>
                                <Text className="text-foreground font-sans-medium text-callout tabular-nums">
                                    {value === null ? emptyValue : rateValueText(value, quote, language)}
                                </Text>
                            </Pressable>
                        );
                    })}
                </View>

                {picked === "custom" ? (
                    <View className={compact ? "grow pt-1" : "pt-4"}>
                        <View className="flex-row items-center justify-between pb-2">
                            <Text className="text-muted text-callout font-sans">
                                {t("calculator.rate.customLabel", { base })}
                            </Text>
                            <Text
                                adjustsFontSizeToFit
                                className="text-foreground font-sans-semibold text-headline tabular-nums"
                                numberOfLines={1}
                            >
                                {symbolPrefix(currencySymbol(quote))}
                                {(customText || "0").replace(".", numberLocale(language).decimal)}
                            </Text>
                        </View>
                        <AmountNumpad
                            code={quote}
                            glyphSize={22}
                            keyRadius={12}
                            keySize={46}
                            fill
                            minorUnits={RATE_DECIMALS}
                            mode="explicitSeparator"
                            onChange={setCustomText}
                            showDisplay={false}
                            value={customText}
                        />
                    </View>
                ) : null}
            </BottomSheetScrollView>
            <View className="px-5" style={{ paddingBottom: sheetBottom, paddingTop: 4 }}>
                <Button
                    className="rounded-full"
                    testID="calculator-apply-rate"
                    disabled={!canApply}
                    fullWidth
                    onPress={apply}
                    size="lg"
                    variant="primary"
                >
                    {t("calculator.rate.use")}
                </Button>
            </View>
        </View>
    );
}
