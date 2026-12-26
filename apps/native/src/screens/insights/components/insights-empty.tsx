import type { ReactNode } from "react";
import { View } from "react-native";

import { ActionRows } from "@/components/action-rows";
import { MonoLabel } from "@/components/mono-label";
import { Text } from "@/components/text";
import type { InsightsPeriod } from "@/domain/insights";
import { useEntryActions } from "@/hooks/use-entry-actions";
import type { TranslationKey } from "@/i18n/catalog";
import { useTranslation } from "@/i18n/context";
import { useReadableGutter } from "@/navigation/screen-frame";

const ADD_TITLE_KEY = {
    month: "insights.empty.add.month",
    week: "insights.empty.add.week",
    year: "insights.empty.add.year",
} satisfies Record<InsightsPeriod, TranslationKey>;

interface InsightsEmptyProps {
    eyebrow: string;
    period: InsightsPeriod;
    /** The pad layout has no title in its bar, so the content draws it. */
    title?: string;
    window: ReactNode;
}

export function InsightsEmpty({ eyebrow, period, title, window }: InsightsEmptyProps) {
    const t = useTranslation();
    const gutter = useReadableGutter(20);
    const { type, scan, importData } = useEntryActions("insights");
    const addRows = [
        { ...type, label: t("insights.empty.log") },
        scan,
        importData ? { ...importData, label: t("insights.empty.import") } : null,
    ];

    return (
        <View style={{ paddingHorizontal: gutter }}>
            {title === undefined ? null : (
                <Text
                    accessibilityRole="header"
                    className="font-sans-bold text-foreground pb-4 text-[34px] leading-[41px] tracking-tight"
                >
                    {title}
                </Text>
            )}

            <View className="flex-row flex-wrap gap-2">{window}</View>

            <View className="pt-3.5">
                <MonoLabel>{eyebrow}</MonoLabel>
                <Text
                    accessibilityRole="header"
                    maxFontSizeMultiplier={2}
                    className="font-sans-bold text-foreground pt-1 text-[26px] leading-8 tracking-tight"
                >
                    {t("insights.empty.title")}
                </Text>
            </View>

            <View className="pt-8">
                <ActionRows rows={addRows} title={t(ADD_TITLE_KEY[period])} />
            </View>
        </View>
    );
}
