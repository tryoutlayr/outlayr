import Tick02Icon from "@hugeicons-pro/core-stroke-rounded/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";
import { useNavigation, useRouter } from "expo-router";
import { HeaderHeightContext } from "expo-router/react-navigation";
import { use, useState } from "react";
import { Platform, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CloseToolbar } from "@/components/close-toolbar";
import { FirstExpenseComposer } from "@/components/first-expense-composer";
import { Text } from "@/components/text";
import { useDatabase } from "@/contexts/local-data-context";
import { useLedgerZone } from "@/data/ledger-zone";
import { useNow } from "@/data/use-now";
import { localDayKey } from "@/domain/local-day";
import { useTranslation } from "@/i18n/context";
import { posthog } from "@/lib/posthog";
import { useHaptics } from "@/lib/use-haptics";
import { setNothingSpentCommand } from "@/state/streak-commands";
import { useAtomCommand } from "@/state/use-atom-command";
import { useColors } from "@/theme/use-colors";

// The reminder fires on the device's day, whatever the ledger's zone.
const { startOfDay } = zonedCalendar(DEVICE_ZONE);

/** Where the evening reminder lands while the ledger is empty. */
export function FirstExpenseReminder() {
    const navigation = useNavigation();
    const router = useRouter();
    const t = useTranslation();
    const haptics = useHaptics();
    const db = useDatabase();
    const zone = useLedgerZone(db);
    const setNothingSpent = useAtomCommand(setNothingSpentCommand);
    const today = startOfDay(new Date(useNow())).getTime();
    // Holds the day it was said, since tomorrow's reminder reuses a screen left open.
    const [spentNothingOn, setSpentNothingOn] = useState<number | null>(null);

    return (
        <>
            <CloseToolbar placement="left" />
            {spentNothingOn === today ? (
                <NothingSpent onDone={() => router.back()} />
            ) : (
                <FirstExpenseComposer
                    onSaved={() => {
                        posthog?.capture("first_expense_reminder_saved");
                        // The save can land after the X, when the person has already moved on.
                        if (navigation.isFocused()) {
                            router.dismissTo("/");
                        }
                    }}
                    onSecondary={() => {
                        posthog?.capture("first_expense_reminder_nothing_spent");
                        haptics("success");
                        setSpentNothingOn(today);
                        // Already counted by the event above, so it sends none of its own.
                        void setNothingSpent({ confirmed: true, day: localDayKey(Date.now(), zone), db });
                    }}
                    secondaryLabel={t("reminder.firstExpense.nothing")}
                    title={t("log.firstExpense.title")}
                />
            )}
        </>
    );
}

function NothingSpent({ onDone }: { onDone: () => void }) {
    const t = useTranslation();
    const colors = useColors();
    const insets = useSafeAreaInsets();
    const headerHeight = use(HeaderHeightContext) ?? 0;
    return (
        <View
            className="bg-background flex-1 px-5"
            style={{
                paddingBottom: Math.max(insets.bottom, 12) + 8,
                paddingTop: Platform.OS === "ios" ? headerHeight : 0,
            }}
        >
            <ScrollView className="flex-1" contentContainerClassName="grow items-center justify-center gap-2 py-4">
                <HugeiconsIcon color={colors.income} icon={Tick02Icon} size={24} strokeWidth={2} />
                <Text
                    accessibilityRole="header"
                    className="font-sans-semibold text-foreground text-center text-[26px] leading-[32px] tracking-tight"
                >
                    {t("reminder.firstExpense.nothingTitle")}
                </Text>
                <Text className="text-foreground text-body text-center">{t("reminder.firstExpense.nothingBody")}</Text>
            </ScrollView>
            <Pressable
                accessibilityLabel={t("common.done")}
                accessibilityRole="button"
                className="bg-accent min-h-12 items-center justify-center rounded-full px-4 py-2 active:opacity-80"
                onPress={onDone}
            >
                <Text className="font-sans-semibold text-accent-foreground text-body text-center">
                    {t("common.done")}
                </Text>
            </Pressable>
        </View>
    );
}
