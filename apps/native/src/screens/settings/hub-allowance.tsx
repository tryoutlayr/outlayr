import { useRouter } from "expo-router";
import { Platform, Pressable, View } from "react-native";

import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { formatSentenceDate } from "@/domain/dates";
import { meterFill } from "@/domain/free-plan";
import { FREE_FILLED_PER_MONTH } from "@/domain/pro-limits";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useAreaColors } from "@/theme/use-area-colors";
import { useColors } from "@/theme/use-colors";
import { useMaterialColors } from "@/theme/use-material-colors";

const ANDROID = Platform.OS === "android";
const SEGMENTS = 10;

export interface HubAllowanceProps {
    reset: Date | null | undefined;
    used: number;
}

/** What is left of the free plan's automatic entries this month. */
export function HubAllowance({ reset, used }: HubAllowanceProps) {
    const router = useRouter();
    const t = useTranslation();
    const { language } = useLanguage();
    const colors = useColors();
    const m3 = useMaterialColors();
    const area = useAreaColors("automation");
    const ink = ANDROID ? m3.primary : area.ink;
    const { filled } = meterFill(used, FREE_FILLED_PER_MONTH, SEGMENTS);
    return (
        <Pressable
            accessibilityRole="button"
            className={cn(
                "gap-2 border-t py-3 active:opacity-60",
                ANDROID ? "border-m3-outline-variant" : "border-separator"
            )}
            onPress={() => router.push("/settings/usage")}
        >
            <View className="flex-row flex-wrap items-baseline justify-between gap-x-3">
                <Text className="text-subtitle font-sans-bold text-foreground">{t("settings.freePlan.pool")}</Text>
                <Text className="text-subtitle font-sans-bold tabular-nums" style={{ color: ink }}>
                    {t("settings.hub.usedOf", { limit: FREE_FILLED_PER_MONTH, used })}
                </Text>
            </View>
            <View className="flex-row gap-1">
                {Array.from({ length: SEGMENTS }, (_, index) => (
                    <View
                        className="h-1.5 flex-1 rounded-full"
                        key={index}
                        style={{ backgroundColor: index < filled ? ink : colors.border }}
                    />
                ))}
            </View>
            {reset ? (
                <Text className="text-footnote text-muted">
                    {t("settings.usage.resets", { date: formatSentenceDate(reset, language) })}
                </Text>
            ) : null}
        </Pressable>
    );
}
