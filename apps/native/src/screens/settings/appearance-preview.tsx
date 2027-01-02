import { View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { AppIconPreview } from "@/components/settings/app-icon-preview";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useGlobalCurrency } from "@/data/app-meta";
import type { AppIconSlug } from "@/domain/app-icons";
import { amountDigits, amountParts, formatAmount, withCurrencySymbol } from "@/domain/money";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useInDetailPane } from "@/navigation/list-detail";
import { useColors } from "@/theme/use-colors";

const WEEK_AMOUNT = 148.2;
const ROW_AMOUNT = 6.7;
const MINUS = "\u2212";
const LINE = "M2 46C24 46 26 18 48 20s26 26 48 22 26-34 48-30 26 24 46 18 24-26 46-26";
const SHADOW = { boxShadow: "0 10px 34px rgba(23, 21, 15, 0.2)" } as const;

/** A made-up week in the theme, the accent and the icon chosen below. A picture: it neither scales nor speaks. */
export function AppearancePreview({ icon }: { icon: AppIconSlug }) {
    const t = useTranslation();
    const colors = useColors();
    const { language } = useLanguage();
    const { showCents } = useDisplaySettings().state;
    const code = useGlobalCurrency(useDatabase());
    const inPane = useInDetailPane();
    const week = amountParts(WEEK_AMOUNT, code, showCents, language);
    const cents = amountDigits(week).slice(week.integer.length);
    return (
        <View
            accessibilityElementsHidden
            // Down through the header's bottom padding, so the card runs off its edge.
            className={cn("items-center", inPane ? "-mb-5" : "-mb-4.5")}
            importantForAccessibility="no-hide-descendants"
        >
            <View
                className="bg-background h-[120px] w-full max-w-[250px] rounded-t-[22px] px-4 pt-3.5"
                style={[{ borderCurve: "continuous" }, SHADOW]}
            >
                <Text
                    allowFontScaling={false}
                    className="text-label font-sans-semibold text-muted leading-[15px]"
                    numberOfLines={1}
                >
                    {t("log.head.period.week")}
                </Text>
                <Text
                    allowFontScaling={false}
                    className="font-sans-bold text-foreground text-[23px] leading-7 tracking-tight tabular-nums"
                    numberOfLines={1}
                >
                    {withCurrencySymbol(week, week.integer)}
                    <Text allowFontScaling={false} className="font-sans-bold text-muted">
                        {cents}
                    </Text>
                </Text>
                <View className="mt-[3px]">
                    <Svg height={30} preserveAspectRatio="none" viewBox="0 0 238 58" width="100%">
                        <Path d={LINE} fill="none" stroke={colors.tint} strokeLinecap="round" strokeWidth={4.5} />
                    </Svg>
                </View>
                <View className="mt-[7px] flex-row items-center gap-2">
                    <AppIconPreview size={22} slug={icon} />
                    <Text
                        allowFontScaling={false}
                        className="text-footnote font-sans-bold text-foreground flex-1"
                        numberOfLines={1}
                    >
                        {t("settings.appearance.sampleShop")}
                    </Text>
                    <Text
                        allowFontScaling={false}
                        className="text-footnote font-sans-bold text-foreground tabular-nums"
                        numberOfLines={1}
                    >
                        {MINUS}
                        {formatAmount(ROW_AMOUNT, code, showCents, language)}
                    </Text>
                </View>
            </View>
        </View>
    );
}
