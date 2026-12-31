import { Image } from "expo-image";
import { View } from "react-native";

import receipt from "@/assets/images/app-icon-previews/receipt.png";
import { FlowFigure } from "@/components/amount-text";
import { FontScaleCapContext, Text } from "@/components/text";
import { formatFixed, numberLocale } from "@/domain/money";
import { LARGEST_TITLE_FONT_SCALE, useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useLanguage } from "@/i18n/context";

import { useArea } from "./area-context";

const WHOLE = { maximumFractionDigits: 0, useGrouping: true } as const;

/** How many entries a page is about, for the top of an `AreaPage`. The digits roll when it changes. */
export function LedgerCount({ caption, count }: { caption: string; count: number }) {
    const { ink } = useArea();
    const { language } = useLanguage();
    const largeText = useAccessibilityTextSize();
    return (
        <View className="flex-row items-end gap-3">
            <View accessibilityLabel={`${formatFixed(count, 0, language)} ${caption}`} accessible className="flex-1">
                {/* The rolling figure is a stop of its own on Android. */}
                <View className="flex-row" importantForAccessibility="no-hide-descendants">
                    <FontScaleCapContext value={LARGEST_TITLE_FONT_SCALE}>
                        <FlowFigure
                            className="font-sans-bold tabular-nums"
                            color={ink}
                            format={WHOLE}
                            locale={numberLocale(language)}
                            size={38}
                            value={count}
                        />
                    </FontScaleCapContext>
                </View>
                <Text className="text-caption font-sans-semibold" style={{ color: ink }}>
                    {caption}
                </Text>
            </View>
            {largeText ? null : (
                <Image
                    accessible={false}
                    contentFit="cover"
                    source={receipt}
                    style={{ borderRadius: 14, height: 60, transform: [{ rotate: "6deg" }], width: 60 }}
                />
            )}
        </View>
    );
}
