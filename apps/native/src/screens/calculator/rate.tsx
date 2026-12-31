import { useRouter } from "expo-router";
import { Button } from "panelui-native/components/button";
import { useState } from "react";
import { Pressable, View, useWindowDimensions } from "react-native";

import { AmountNumpad } from "@/components/amount-numpad";
import { AppSymbol } from "@/components/app-symbol";
import { ContentSheet } from "@/components/content-sheet";
import { Text } from "@/components/text";
import { formatDayMonth } from "@/domain/dates";
import { currencySymbol, numberLocale, symbolPrefix } from "@/domain/money";
import { numpadToNumber } from "@/domain/numpad";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useColors } from "@/theme/use-colors";

import { RATE_DECIMALS, rateTypeKey, rateValueText } from "./format";
import type { CalculatorRateType } from "./format";
import { useCalculatorRates } from "./rate-state";
import type { RateState } from "./rate-state";
import { calculatorSession, useCalculatorSession } from "./session-store";

export function CalculatorRateScreen() {
    const t = useTranslation();
    const { rate } = useCalculatorSession();
    // The calculator writes the effective rate before pushing this route; a cold link has no pair to quote one for.
    if (rate === null) {
        return null;
    }
    return (
        <ContentSheet closePlacement="right" title={t("calculator.rate.title")}>
            <RateStep rate={rate} />
        </ContentSheet>
    );
}

function RateStep({ rate }: { rate: RateState }) {
    const t = useTranslation();
    const { language } = useLanguage();
    const colors = useColors();
    const router = useRouter();
    const compact = useWindowDimensions().height < 700;
    const { rateOptions } = useCalculatorRates(rate);
    const [picked, setPicked] = useState<CalculatorRateType>(
        rateOptions.some((option) => option.type === rate.type && option.value !== null) ? rate.type : "custom"
    );
    const [customText, setCustomText] = useState(rate.customRate ?? "");
    const customValue = numpadToNumber(customText);
    const pickedOption = rateOptions.find((option) => option.type === picked);
    const canApply = picked === "custom" ? customValue > 0 : (pickedOption?.value ?? null) !== null;

    const apply = () => {
        if (!canApply) {
            return;
        }
        calculatorSession.setRate({
            ...rate,
            customRate: picked === "custom" ? customText.replace(/\.$/u, "") : rate.customRate,
            type: picked,
        });
        router.back();
    };

    return (
        <>
            <View className="bg-surface overflow-hidden rounded-2xl">
                {rateOptions.map(({ type, value, date }, index) => {
                    const disabled = type !== "custom" && value === null;
                    const active = picked === type;
                    const emptyValue = type === "custom" ? "" : t("calculator.rate.unavailable");
                    return (
                        <Pressable
                            accessibilityRole="radio"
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
                            testID={`calculator-rate-${type}`}
                        >
                            <AppSymbol
                                name={active ? "checkmark.circle.fill" : "circle"}
                                size={21}
                                tintColor={active ? colors.tint : colors.muted}
                            />
                            <View className="flex-1">
                                <Text className="text-foreground font-sans-medium text-body">
                                    {t(rateTypeKey(type, rate.base, rate.quote))}
                                </Text>
                                {date === null ? null : (
                                    <Text className="text-muted text-caption">{formatDayMonth(date, language)}</Text>
                                )}
                            </View>
                            <Text className="text-foreground font-sans-medium text-callout tabular-nums">
                                {value === null ? emptyValue : rateValueText(value, rate.quote, language)}
                            </Text>
                        </Pressable>
                    );
                })}
            </View>

            {picked === "custom" ? (
                <View className={compact ? "pt-1" : "pt-4"}>
                    <View className="flex-row items-center justify-between pb-2">
                        <Text className="text-muted text-callout font-sans">
                            {t("calculator.rate.customLabel", { base: rate.base })}
                        </Text>
                        <Text
                            adjustsFontSizeToFit
                            className="text-foreground font-sans-semibold text-headline tabular-nums"
                            numberOfLines={1}
                        >
                            {symbolPrefix(currencySymbol(rate.quote))}
                            {(customText || "0").replace(".", numberLocale(language).decimal)}
                        </Text>
                    </View>
                    <AmountNumpad
                        code={rate.quote}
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

            <Button
                className="rounded-full"
                disabled={!canApply}
                fullWidth
                onPress={apply}
                size="lg"
                testID="calculator-apply-rate"
                variant="primary"
            >
                {t("calculator.rate.use")}
            </Button>
        </>
    );
}
