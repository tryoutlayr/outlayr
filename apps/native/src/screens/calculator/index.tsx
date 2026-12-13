import type { BottomSheetModal } from "@expo/ui/community/bottom-sheet";
import ArrowUpDownIcon from "@hugeicons-pro/core-stroke-rounded/ArrowUpDownIcon";
import CheckIcon from "@hugeicons-pro/core-stroke-rounded/CheckIcon";
import ChevronDownIcon from "@hugeicons-pro/core-stroke-rounded/ChevronDownIcon";
import Copy01Icon from "@hugeicons-pro/core-stroke-rounded/Copy01Icon";
import Download01Icon from "@hugeicons-pro/core-stroke-rounded/Download01Icon";
import Share01Icon from "@hugeicons-pro/core-stroke-rounded/Share01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Stack } from "expo-router";
import { Button } from "panelui-native/components/button";
import { useRef, useState } from "react";
import { Clipboard, Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AmountNumpad } from "@/components/amount-numpad";
import { FlowAmount, fittedHeroSize } from "@/components/amount-text";
import { CurrencyPickerSheet } from "@/components/currency-picker-sheet";
import { Text } from "@/components/text";
import { useDatabase } from "@/contexts/local-data-context";
import { useGlobalCurrency } from "@/data/app-meta";
import { pairRateSource, useTransferRates } from "@/data/transfer-rates";
import { useNow } from "@/data/use-now";
import {
    amountTextFor,
    convertAmount,
    INITIAL_ARITHMETIC,
    otherSide,
    parseAmountText,
    pressEquals,
    pressOperator,
    roundToCurrency,
    swapCalculator,
} from "@/domain/calculator";
import type { CalculatorOperator, CalculatorRateQuote, CalculatorSide } from "@/domain/calculator";
import { formatDayMonth } from "@/domain/dates";
import { currencySymbol, symbolPrefix, minorUnitsFor } from "@/domain/money";
import type { NumpadKey } from "@/domain/numpad";
import { marketRateFor } from "@/domain/transfer-rate-options";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useOnMount, useTimers } from "@/lib/lifecycle";
import { useHaptics } from "@/lib/use-haptics";
import { useColors } from "@/theme/use-colors";

import { CalculatorActionsSheet } from "./actions-sheet";
import type { CalculatorActionStart } from "./actions-sheet";
import { calculatorAmountText, conversionLine, rateLineText, rateTypeKey } from "./format";
import type { CalculatorRateType } from "./format";
import { RateSheet } from "./rate-sheet";
import type { RateOption } from "./rate-sheet";
import { useCalculatorProfiles } from "./use-profiles";

const NOTICE_KEY = "outlayr.calculator.payment-notice";

const OPERATORS: readonly { glyph: string; key: CalculatorOperator | "equals" }[] = [
    { glyph: "÷", key: "divide" },
    { glyph: "×", key: "multiply" },
    { glyph: "−", key: "subtract" },
    { glyph: "+", key: "add" },
    { glyph: "=", key: "equals" },
];

interface RateState {
    base: string;
    customRate: number | null;
    quote: string;
    type: CalculatorRateType;
}

function defaultRate(top: string, bottom: string): RateState {
    const reverse = top === "VES";
    return { base: reverse ? bottom : top, customRate: null, quote: reverse ? top : bottom, type: "official" };
}

export function CalculatorScreen() {
    const db = useDatabase();
    const now = useNow();
    const t = useTranslation();
    const { language } = useLanguage();
    const colors = useColors();
    const haptics = useHaptics();
    const insets = useSafeAreaInsets();
    const { height: windowHeight } = useWindowDimensions();
    const compact = windowHeight < 700;
    const timers = useTimers();
    const profiles = useCalculatorProfiles();

    const home = useGlobalCurrency(db);
    const [currencies, setCurrencies] = useState({ bottom: home === "USD" ? "VES" : home, top: "USD" });
    const [active, setActive] = useState<CalculatorSide>("top");
    const [sourceSide, setSourceSide] = useState<CalculatorSide>("top");
    const [operand, setOperand] = useState(0);
    const [entry, setEntry] = useState("");
    const [arithmetic, setArithmetic] = useState(INITIAL_ARITHMETIC);
    const [failure, setFailure] = useState<string | null>(null);
    const [rate, setRate] = useState(() => defaultRate(currencies.top, currencies.bottom));
    const [pickerSide, setPickerSide] = useState<CalculatorSide>("top");
    const [rateSession, setRateSession] = useState(0);
    const [actionSession, setActionSession] = useState(0);
    const [actionStart, setActionStart] = useState<CalculatorActionStart>({ intent: "share", step: "share" });
    const [noticeSeen, setNoticeSeen] = useState(false);
    const [copied, setCopied] = useState(false);

    const currencySheet = useRef<BottomSheetModal>(null);
    const rateSheet = useRef<BottomSheetModal>(null);
    const actionsSheet = useRef<BottomSheetModal>(null);

    useOnMount(() => {
        let live = true;
        AsyncStorage.getItem(NOTICE_KEY)
            .then((seen) => {
                if (live && seen !== null) {
                    setNoticeSeen(true);
                }
            })
            .catch(() => undefined);
        return () => {
            live = false;
        };
    });

    const rateTables = useTransferRates(db, [rate.base, rate.quote], ["official", "eur_reference"]);
    const date = new Date(now);
    const table = rate.type === "custom" ? undefined : rateTables[rate.type];
    const marketValue = table === undefined ? null : marketRateFor(rate.base, rate.quote, date, table);
    const rateValue = effectiveRate(rate, marketValue);
    const quote: CalculatorRateQuote | null =
        rateValue === null ? null : { base: rate.base, quote: rate.quote, value: rateValue };

    const activeCode = currencies[active];
    const inactive = otherSide(sourceSide);
    const inactiveCode = currencies[inactive];
    const typedAmount = parseAmountText(entry);
    const inactiveValue =
        quote === null ? null : convertAmount(typedAmount, currencies[sourceSide], inactiveCode, quote);
    const activeAmount = active === sourceSide ? typedAmount : (inactiveValue ?? 0);
    const bottomValue = sourceSide === "bottom" ? typedAmount : inactiveValue;
    const topValue = sourceSide === "top" ? typedAmount : inactiveValue;
    const bottomAmountLine = bottomValue === null ? "" : calculatorAmountText(bottomValue, currencies.bottom, language);
    const conversion =
        topValue === null || quote === null
            ? ""
            : conversionLine(t, language, {
                  amount: topValue,
                  code: currencies.top,
                  rate: quote,
              });
    const source = table === undefined ? null : pairRateSource(rate.base, rate.quote, date, table);
    const typeLabel = t(rateTypeKey(rate.type, rate.quote));
    const rateMeta = source === null ? typeLabel : `${formatDayMonth(source.date, language)} · ${typeLabel}`;
    const mainRate =
        rateValue === null ? t("calculator.rate.set") : rateLineText(rate.base, rate.quote, rateValue, language);
    const rateLine = rateValue === null ? mainRate : `${mainRate} · ${rateMeta}`;
    const hasAmount =
        bottomValue !== null &&
        bottomValue !== 0 &&
        inactiveValue !== null &&
        failure === null &&
        arithmetic.pending === null;
    const allowEurReference = rate.base === "USD" && rate.quote === "VES";

    const rateOptions: RateOption[] = (
        allowEurReference ? (["official", "eur_reference"] as const) : (["official"] as const)
    ).map((type) => {
        const held = rateTables[type];
        const value = held === undefined ? null : marketRateFor(rate.base, rate.quote, date, held);
        const heldSource = held === undefined ? null : pairRateSource(rate.base, rate.quote, date, held);
        return { date: heldSource?.date ?? null, type, value };
    });
    rateOptions.push({ date: null, type: "custom", value: rate.customRate });

    const selectSide = (side: CalculatorSide) => {
        if (side === active) {
            return;
        }
        setActive(side);
        setArithmetic({ ...INITIAL_ARITHMETIC, replace: true });
        setFailure(null);
    };

    const swap = () => {
        const swapped = swapCalculator(active, currencies);
        setCurrencies(swapped.currencies);
        setOperand((index) => index + 1);
        setActive(swapped.active);
        setSourceSide(otherSide(sourceSide));
        setArithmetic({ ...INITIAL_ARITHMETIC, replace: true });
        setFailure(null);
    };

    const chooseCurrency = (code: string) => {
        const other = otherSide(pickerSide);
        if (code === currencies[other]) {
            swap();
            currencySheet.current?.dismiss();
            return;
        }
        const next = { ...currencies, [pickerSide]: code };
        setCurrencies(next);
        const nextActiveCode = next[sourceSide];
        // A 0-decimal currency must not keep a decimal point it can no longer type past.
        setEntry(amountTextFor(roundToCurrency(typedAmount, nextActiveCode), nextActiveCode));
        const kept =
            (next.top === rate.base && next.bottom === rate.quote) ||
            (next.top === rate.quote && next.bottom === rate.base);
        if (!kept) {
            setRate(defaultRate(next.top, next.bottom));
            setArithmetic(INITIAL_ARITHMETIC);
            setFailure(null);
        }
        currencySheet.current?.dismiss();
    };

    const pressKey = (next: string, key: NumpadKey) => {
        setFailure(null);
        setSourceSide(active);
        setEntry(next);
        if (key === "clear" || arithmetic.pending === null) {
            setArithmetic(INITIAL_ARITHMETIC);
        } else if (arithmetic.replace) {
            setArithmetic({ ...arithmetic, replace: false });
        }
    };

    const calculate = (operator: CalculatorOperator | "equals") => {
        haptics("keyTap");
        const outcome =
            operator === "equals"
                ? pressEquals(arithmetic, activeAmount)
                : pressOperator(arithmetic, operator, activeAmount);
        if (outcome.error !== null) {
            setFailure(
                t(outcome.error === "divideByZero" ? "calculator.error.divideByZero" : "calculator.error.notFinite")
            );
            setArithmetic(INITIAL_ARITHMETIC);
            return;
        }
        setFailure(null);
        setArithmetic(outcome.state);
        // The shared keypad chains fast taps by entry text. Each operand starts with the same empty text.
        setOperand((index) => index + 1);
        if (outcome.value !== null) {
            setSourceSide(active);
            setEntry(amountTextFor(roundToCurrency(outcome.value, activeCode), activeCode));
        }
    };

    const copyAmount = () => {
        Clipboard.setString(bottomAmountLine);
        setCopied(true);
        timers.after(2000, () => setCopied(false));
    };

    const openCurrency = (side: CalculatorSide) => {
        setPickerSide(side);
        timers.frame(() => currencySheet.current?.present());
    };

    const openRate = () => {
        setRateSession((count) => count + 1);
        timers.frame(() => rateSheet.current?.present());
    };

    const openActions = (start: CalculatorActionStart) => {
        setActionStart(start);
        setActionSession((count) => count + 1);
        timers.frame(() => actionsSheet.current?.present());
    };

    const dismissNotice = () => {
        setNoticeSeen(true);
        AsyncStorage.setItem(NOTICE_KEY, "1").catch(() => undefined);
    };

    return (
        <View className="bg-background flex-1">
            <Stack.Screen options={{ title: t("nav.calculator") }} />
            <View className="flex-1" style={{ paddingBottom: insets.bottom + 8, paddingTop: 8 }}>
                <View className="w-full flex-1 self-center px-5" style={{ maxWidth: 440 }}>
                    <ScrollView
                        contentContainerStyle={{ flexGrow: 1 }}
                        showsVerticalScrollIndicator={false}
                        keyboardShouldPersistTaps="handled"
                    >
                        <View className="grow justify-evenly" style={{ minHeight: compact ? 243 : 292 }}>
                            <AmountBlock
                                active={active === "top"}
                                code={currencies.top}
                                compact={compact}
                                onPress={() => selectSide("top")}
                                onPressCurrency={() => openCurrency("top")}
                                value={topValue}
                            />
                            <SwapRow compact={compact} onPress={swap} />
                            <AmountBlock
                                active={active === "bottom"}
                                code={currencies.bottom}
                                compact={compact}
                                onPress={() => selectSide("bottom")}
                                onPressCurrency={() => openCurrency("bottom")}
                                value={bottomValue}
                            />
                            <Pressable
                                accessibilityLabel={t("calculator.a11y.rate", { rate: rateLine })}
                                accessibilityRole="button"
                                className="flex-row items-center justify-center gap-1.5 py-1.5 active:opacity-60"
                                onPress={openRate}
                                testID="calculator-rate"
                            >
                                <Text
                                    className="text-foreground text-callout font-sans"
                                    numberOfLines={1}
                                    style={{ flexShrink: 1 }}
                                >
                                    {mainRate}
                                </Text>
                                {rateValue === null ? null : (
                                    <Text
                                        className="text-muted text-caption"
                                        numberOfLines={1}
                                        style={{ flexShrink: 1 }}
                                    >
                                        · {rateMeta}
                                    </Text>
                                )}
                                <HugeiconsIcon color={colors.muted} icon={ChevronDownIcon} size={15} />
                            </Pressable>
                        </View>

                        <View className="gap-2">
                            {failure === null ? null : (
                                <Text
                                    accessibilityLiveRegion="polite"
                                    className="text-danger text-caption text-center font-sans"
                                >
                                    {failure}
                                </Text>
                            )}

                            <View className="flex-row gap-2">
                                <Pressable
                                    accessibilityLabel={
                                        copied ? t("calculator.action.copied") : t("calculator.action.copy")
                                    }
                                    accessibilityRole="button"
                                    className="bg-surface h-11 w-11 items-center justify-center rounded-full active:opacity-60"
                                    disabled={!hasAmount}
                                    hitSlop={6}
                                    onPress={copyAmount}
                                >
                                    <HugeiconsIcon
                                        color={hasAmount ? colors.foreground : colors.muted}
                                        icon={copied ? CheckIcon : Copy01Icon}
                                        size={19}
                                    />
                                </Pressable>
                                <Button
                                    className="flex-1 rounded-full"
                                    disabled={!hasAmount}
                                    onPress={() => openActions({ intent: "share", step: "share" })}
                                    size="md"
                                    startContent={
                                        <HugeiconsIcon color={colors.foreground} icon={Share01Icon} size={18} />
                                    }
                                    variant="secondary"
                                >
                                    {t("calculator.action.share")}
                                </Button>
                                <Button
                                    className="flex-1 rounded-full"
                                    disabled={!hasAmount || (bottomValue ?? 0) <= 0}
                                    onPress={() => openActions({ intent: "request", step: "details" })}
                                    size="md"
                                    startContent={
                                        <HugeiconsIcon
                                            color={colors.accentForeground}
                                            icon={Download01Icon}
                                            size={18}
                                        />
                                    }
                                    variant="primary"
                                >
                                    {t("calculator.action.request")}
                                </Button>
                            </View>

                            <View className="flex-row gap-2">
                                {OPERATORS.map((operator) => {
                                    const selected = operator.key !== "equals" && arithmetic.pending === operator.key;
                                    return (
                                        <Pressable
                                            accessibilityLabel={t(`calculator.op.${operator.key}`)}
                                            accessibilityRole="button"
                                            className="flex-1 items-center justify-center rounded-xl active:opacity-65"
                                            key={operator.key}
                                            onPress={() => calculate(operator.key)}
                                            style={{
                                                backgroundColor: selected ? colors.tint : colors.surface,
                                                height: compact ? 36 : 40,
                                            }}
                                        >
                                            <Text
                                                style={{
                                                    color: selected ? colors.accentForeground : colors.foreground,
                                                    fontSize: 20,
                                                }}
                                            >
                                                {operator.glyph}
                                            </Text>
                                        </Pressable>
                                    );
                                })}
                            </View>

                            <AmountNumpad
                                key={`${activeCode}-${operand}`}
                                code={activeCode}
                                fill
                                keySize={compact ? 42 : 48}
                                minorUnits={minorUnitsFor(activeCode)}
                                mode="explicitSeparator"
                                onChange={pressKey}
                                showDisplay={false}
                                value={arithmetic.replace || sourceSide !== active ? "" : entry}
                            />
                        </View>
                    </ScrollView>
                </View>
            </View>

            <CurrencyPickerSheet onSelect={chooseCurrency} ref={currencySheet} selected={currencies[pickerSide]} />

            <RateSheet
                base={rate.base}
                customRate={rate.customRate}
                onApply={(choice) => setRate({ ...rate, customRate: choice.customRate, type: choice.type })}
                onClose={() => rateSheet.current?.dismiss()}
                options={rateOptions}
                quote={rate.quote}
                ref={rateSheet}
                selected={rate.type}
                session={rateSession}
            />

            <CalculatorActionsSheet
                amountLine={bottomAmountLine}
                conversionLine={conversion}
                noticeSeen={noticeSeen}
                onClose={() => actionsSheet.current?.dismiss()}
                onDeleteProfile={profiles.remove}
                onNoticeSeen={dismissNotice}
                onSaveProfile={profiles.save}
                profiles={profiles.profiles ?? []}
                profilesFailed={profiles.failed}
                rateLine={rateLine}
                ref={actionsSheet}
                session={actionSession}
                start={actionStart}
            />
        </View>
    );
}

function effectiveRate(rate: RateState, marketValue: number | null): number | null {
    if (rate.type !== "custom") {
        return marketValue;
    }
    const custom = rate.customRate;
    return custom !== null && Number.isFinite(custom) && custom > 0 ? custom : null;
}

function AmountBlock({
    active,
    code,
    compact,
    onPress,
    onPressCurrency,
    value,
}: {
    active: boolean;
    code: string;
    compact: boolean;
    onPress: () => void;
    onPressCurrency: () => void;
    value: number | null;
}) {
    const t = useTranslation();
    const { language } = useLanguage();
    const colors = useColors();
    const { width, fontScale } = useWindowDimensions();
    const shown = value === null ? "·" : calculatorAmountText(value, code, language);
    return (
        <View className="items-center gap-1">
            <Pressable
                accessibilityLabel={t("calculator.a11y.currency", { currency: code })}
                accessibilityRole="button"
                className="flex-row items-center gap-1 py-1 active:opacity-60"
                hitSlop={8}
                onPress={onPressCurrency}
            >
                <Text className="text-foreground font-sans-semibold text-callout">{code}</Text>
                <HugeiconsIcon color={colors.muted} icon={ChevronDownIcon} size={14} />
            </Pressable>
            <Pressable
                accessibilityLabel={t(active ? "calculator.a11y.amountEditing" : "calculator.a11y.amount", {
                    amount: shown,
                    currency: code,
                })}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                className="flex-row items-center justify-center px-1 active:opacity-60"
                onPress={onPress}
            >
                {value === null ? (
                    <Text className="text-muted text-title">…</Text>
                ) : (
                    <FlowAmount
                        amount={value}
                        code={code}
                        prefix={`${value < 0 ? "-" : ""}${symbolPrefix(currencySymbol(code))}`}
                        showCents
                        still={active}
                        className="text-foreground font-sans-semibold tabular-nums"
                        size={fittedHeroSize(
                            compact ? 34 : 46,
                            value,
                            minorUnitsFor(code),
                            Math.min(440, width) - 80,
                            fontScale,
                            14
                        )}
                    />
                )}
                {active ? (
                    <View
                        style={{
                            backgroundColor: colors.tint,
                            borderRadius: 2,
                            height: compact ? 26 : 34,
                            marginLeft: 3,
                            width: 2.5,
                        }}
                    />
                ) : null}
            </Pressable>
        </View>
    );
}

function SwapRow({ compact, onPress }: { compact: boolean; onPress: () => void }) {
    const t = useTranslation();
    const colors = useColors();
    return (
        <View className="flex-row items-center gap-3 py-1">
            <View style={{ backgroundColor: colors.border, flex: 1, height: 1 }} />
            <Pressable
                accessibilityLabel={t("calculator.a11y.swap")}
                accessibilityRole="button"
                className="items-center justify-center rounded-full active:scale-95 active:opacity-80"
                onPress={onPress}
                style={{ backgroundColor: colors.accent, height: compact ? 38 : 44, width: compact ? 38 : 44 }}
            >
                <HugeiconsIcon color={colors.accentForeground} icon={ArrowUpDownIcon} size={22} />
            </Pressable>
            <View style={{ backgroundColor: colors.border, flex: 1, height: 1 }} />
        </View>
    );
}
