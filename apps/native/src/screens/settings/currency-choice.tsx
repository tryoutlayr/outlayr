import Search01Icon from "@hugeicons-pro/core-stroke-rounded/Search01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { useState } from "react";
import type { ReactNode } from "react";
import { Platform, View } from "react-native";
import Animated from "react-native-reanimated";

import { PressScale } from "@/components/press-scale";
import { coinColor, CurrencyCoin } from "@/components/settings/currency-coin";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import type { TranslationKey } from "@/i18n/catalog";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useHaptics } from "@/lib/use-haptics";
import { currencyName } from "@/screens/onboarding/money";
import { DISSOLVE_MS } from "@/theme/motion";
import { useColors } from "@/theme/use-colors";
import { useMaterialColors } from "@/theme/use-material-colors";

const COIN = 42;
const RING = 51;
const COINS = 4;
const COMMON = ["USD", "EUR", "USDT", "GBP"] as const;

/** Every other currency goes by its code: two dollars or two pesos would read the same. */
const SHORT_NAMES = new Map<string, TranslationKey>([
    ["EUR", "settings.money.euro"],
    ["USD", "settings.money.dollar"],
    ["VES", "settings.money.bolivar"],
]);

/** The favourites, with the common ones after them. `kept` leads when it is neither. */
function quickCurrencies(favourites: readonly string[], kept: string): string[] {
    const usual = [...new Set([...favourites, ...COMMON])].slice(0, COINS);
    return usual.includes(kept) ? usual : [kept, ...usual.slice(0, COINS - 1)];
}

interface CoinButtonProps {
    accessibilityLabel: string;
    children: ReactNode;
    label: string;
    onPress: () => void;
    /** Left out by a button that chooses nothing itself. */
    selected?: boolean;
    /** One coin a line, its name beside it. */
    stacked: boolean;
    testID: string;
}

function CoinButton({ accessibilityLabel, children, label, onPress, selected, stacked, testID }: CoinButtonProps) {
    return (
        <PressScale
            accessibilityLabel={accessibilityLabel}
            accessibilityRole={selected === undefined ? "button" : "radio"}
            accessibilityState={selected === undefined ? undefined : { checked: selected }}
            className={stacked ? "flex-row items-center gap-3 py-1" : "flex-1 items-center gap-0.5"}
            onPress={onPress}
            testID={testID}
        >
            {children}
            <Text
                className={cn(
                    "font-sans-semibold",
                    stacked ? "text-body flex-1" : "text-label text-center",
                    selected ? "text-foreground" : "text-muted"
                )}
                numberOfLines={stacked ? undefined : 1}
            >
                {label}
            </Text>
        </PressScale>
    );
}

function RingedCoin({ code, selected }: { code: string; selected: boolean }) {
    return (
        <View className="items-center justify-center" style={{ height: RING, width: RING }}>
            <Animated.View
                className="absolute inset-0 rounded-full border-2"
                style={{
                    borderColor: coinColor(code),
                    opacity: selected ? 1 : 0,
                    transitionDuration: DISSOLVE_MS,
                    transitionProperty: "opacity",
                }}
            />
            <CurrencyCoin code={code} size={COIN} />
        </View>
    );
}

export interface CurrencyChoiceProps {
    favourites: readonly string[];
    onChange: (code: string) => void;
    onMore: () => void;
    value: string;
}

/** The currencies in use, one tap away, and the full list behind the last button. */
export function CurrencyChoice({ favourites, onChange, onMore, value }: CurrencyChoiceProps) {
    const t = useTranslation();
    const { language } = useLanguage();
    const haptics = useHaptics();
    const colors = useColors();
    const m3 = useMaterialColors();
    const [width, setWidth] = useState(Number.POSITIVE_INFINITY);
    const stacked = useAccessibilityTextSize() || width < RING * (COINS + 1);
    // A currency from the full list stays after another coin is tapped, or there would be no tap back to it.
    const [kept, setKept] = useState(value);
    const codes = quickCurrencies(favourites, kept);
    if (!codes.includes(value)) {
        setKept(value);
    }
    return (
        <View
            accessibilityRole="radiogroup"
            className={stacked ? "py-2" : "flex-row pt-1.5 pb-2.5"}
            onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
        >
            {codes.map((code) => {
                const short = SHORT_NAMES.get(code);
                return (
                    <CoinButton
                        accessibilityLabel={currencyName(code, language)}
                        key={code}
                        label={short === undefined ? code : t(short)}
                        onPress={() => {
                            if (code !== value) {
                                haptics("selection");
                                onChange(code);
                            }
                        }}
                        selected={code === value}
                        stacked={stacked}
                        testID={`currency-${code}`}
                    >
                        <RingedCoin code={code} selected={code === value} />
                    </CoinButton>
                );
            })}
            <CoinButton
                accessibilityLabel={t("settings.money.moreCurrencies")}
                label={t("settings.money.more")}
                onPress={onMore}
                stacked={stacked}
                testID="currency-more"
            >
                <View className="items-center justify-center" style={{ height: RING, width: RING }}>
                    <View
                        className="items-center justify-center rounded-full"
                        style={{
                            backgroundColor: Platform.OS === "android" ? m3.outlineVariant : colors.border,
                            height: COIN,
                            width: COIN,
                        }}
                    >
                        <HugeiconsIcon color={colors.foreground} icon={Search01Icon} size={18} strokeWidth={2.2} />
                    </View>
                </View>
            </CoinButton>
        </View>
    );
}
