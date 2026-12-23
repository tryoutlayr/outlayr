import ArrowDown01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowDown01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { Platform, Pressable, StyleSheet, View } from "react-native";

import type { ActionMenuItem } from "@/components/action-menu";
import { TapMenu } from "@/components/tap-menu";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useTranslation } from "@/i18n/context";
import type { PaydayRhythmParam } from "@/screens/payday";

interface PaydayInviteProps {
    accent: string;
    android: boolean;
    dateLabel: string;
    hairline: string;
    mutedColor: string;
    onOpen: (rhythm: PaydayRhythmParam) => void;
    textColor: string;
}

export function PaydayInvite({
    accent,
    android,
    dateLabel,
    hairline,
    mutedColor,
    onOpen,
    textColor,
}: PaydayInviteProps) {
    const t = useTranslation();
    const minHeight = android ? 48 : 44;
    const moreItems: ActionMenuItem[] = [
        { id: "weekly", label: t("payday.option.weekly"), onPress: () => onOpen("weekly") },
        { id: "fortnightly", label: t("payday.option.fortnightly"), onPress: () => onOpen("fortnightly") },
        { id: "varies", label: t("payday.option.varies"), onPress: () => onOpen("varies") },
    ];
    const accentText = { color: accent };
    return (
        <View>
            <Text
                accessibilityRole="header"
                className={cn("text-title android:font-sans-medium ios:font-sans-bold", textColor)}
                style={styles.heading}
            >
                {t("payday.invite.title")}
            </Text>
            <Text className={cn("text-callout leading-snug", mutedColor)}>
                {t("payday.invite.detail", { date: dateLabel })}
            </Text>
            <View className="mt-3" style={{ backgroundColor: hairline, height: StyleSheet.hairlineWidth }} />
            <View className="flex-row flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <Pressable
                    accessibilityRole="button"
                    className="justify-center active:opacity-60"
                    onPress={() => onOpen("monthly")}
                    style={{ minHeight }}
                    testID="payday-invite-monthly"
                >
                    <Text className="font-sans-medium text-body" style={accentText}>
                        {t("payday.option.monthly")}
                    </Text>
                </Pressable>
                <Pressable
                    accessibilityRole="button"
                    className="justify-center active:opacity-60"
                    onPress={() => onOpen("twice")}
                    style={{ minHeight }}
                    testID="payday-invite-twice"
                >
                    <Text className="font-sans-medium text-body" style={accentText}>
                        {t("payday.option.twice")}
                    </Text>
                </Pressable>
                <TapMenu accessibilityLabel={t("payday.option.more")} items={moreItems} testID="payday-invite-more">
                    <View
                        accessibilityLabel={t("payday.option.more")}
                        accessibilityRole="button"
                        className="flex-row items-center gap-1"
                        style={{ minHeight }}
                        testID={Platform.OS === "ios" ? "payday-invite-more" : undefined}
                    >
                        <Text className="font-sans-medium text-body" style={accentText}>
                            {t("payday.option.more")}
                        </Text>
                        <HugeiconsIcon color={accent} icon={ArrowDown01Icon} size={16} strokeWidth={2} />
                    </View>
                </TapMenu>
            </View>
            <View style={{ backgroundColor: hairline, height: StyleSheet.hairlineWidth }} />
        </View>
    );
}

const styles = StyleSheet.create({
    heading: { marginBottom: 6 },
});
