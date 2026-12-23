import ArrowDown01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowDown01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { Platform, Pressable, View } from "react-native";
import Animated from "react-native-reanimated";

import { HeroNumber } from "@/components/amount-text";
import { useSentenceShake } from "@/components/sentence/use-sentence-shake";
import { Text } from "@/components/text";
import { useTranslation } from "@/i18n/context";
import { useScreenSize } from "@/navigation/screen-frame";
import { useColors } from "@/theme/use-colors";
import { useMaterialColors } from "@/theme/use-material-colors";

const AMOUNT_SIZE = 46;
const CURRENCY_ALLOWANCE = 72;
const HORIZONTAL_PADDING = 40;

interface PaydayAmountProps {
    amount: number;
    code: string;
    empty: boolean;
    flagged: boolean;
    onCurrency: () => void;
    showCents: boolean;
}

export function PaydayAmount({ amount, code, empty, flagged, onCurrency, showCents }: PaydayAmountProps) {
    const t = useTranslation();
    const colors = useColors();
    const m3 = useMaterialColors();
    const { width } = useScreenSize();
    const shakeStyle = useSentenceShake(flagged);
    const android = Platform.OS === "android";
    const accent = android ? m3.primary : colors.tint;
    const fitWidth = Math.max(120, width - HORIZONTAL_PADDING - CURRENCY_ALLOWANCE);

    return (
        <Animated.View style={shakeStyle} testID="payday-amount">
            <View className="flex-row flex-wrap items-baseline gap-x-2">
                {empty ? (
                    <Text className="font-sans-medium text-muted" style={{ fontSize: AMOUNT_SIZE, lineHeight: 52 }}>
                        {t("payday.field.amount")}
                    </Text>
                ) : (
                    <HeroNumber
                        amount={amount}
                        code={code}
                        fitWidth={fitWidth}
                        showCents={showCents}
                        sign=""
                        size={AMOUNT_SIZE}
                        still
                    />
                )}
                <Pressable
                    accessibilityLabel={t("payday.field.currency")}
                    accessibilityRole="button"
                    accessibilityValue={{ text: code }}
                    className="min-h-11 flex-row items-center gap-1 active:opacity-60"
                    hitSlop={8}
                    onPress={onCurrency}
                    testID="payday-currency"
                >
                    <Text className="font-sans-medium text-callout" style={{ color: accent }}>
                        {code}
                    </Text>
                    <HugeiconsIcon color={accent} icon={ArrowDown01Icon} size={14} strokeWidth={2} />
                </Pressable>
            </View>
        </Animated.View>
    );
}
