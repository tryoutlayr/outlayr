import Tick02Icon from "@hugeicons-pro/core-stroke-rounded/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, View } from "react-native";
import Animated, { FadeIn, LinearTransition } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ScreenHeader } from "@/components/screen-header";
import { SwapLabel } from "@/components/swap-label";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useSetting } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useLedgerZone } from "@/data/ledger-zone";
import { useStreakDays } from "@/data/streak-days";
import type { StreakDays } from "@/data/streak-days";
import { useNow } from "@/data/use-now";
import { formatDayTitle, formatTargetDate } from "@/domain/dates";
import { dayNumber, dayNumberKey, dayNumberStart } from "@/domain/streak";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useReadableGutter } from "@/navigation/screen-frame";
import { DISSOLVE_MS, EASE_DISSOLVE, EASE_OUT } from "@/theme/motion";
import { useColors } from "@/theme/use-colors";

import { DayMark } from "./components/day-mark";
import type { DayKind } from "./components/day-mark";
import { NothingSpentButton } from "./components/nothing-spent-button";
import { StreakCalendar } from "./components/streak-calendar";

const SETTLE = LinearTransition.duration(220).easing(EASE_OUT);
const ARRIVE = FadeIn.duration(DISSOLVE_MS).easing(EASE_DISSOLVE.factory());

/** A streak screen opened over an empty ledger, from an old link. */
const EMPTY: Pick<StreakDays, "entryDays" | "nothingDays" | "streak"> = {
    entryDays: [],
    nothingDays: [],
    streak: { best: 0, covered: new Set(), current: 0, record: false, since: null, today: "open" },
};

const LEGEND = [
    { kind: "entries", label: "streak.entries" },
    { kind: "nothing", label: "streak.nothing" },
    { kind: "covered", label: "streak.covered" },
] as const;

export function StreakScreen() {
    const db = useDatabase();
    const router = useRouter();
    const t = useTranslation();
    const { language } = useLanguage();
    const colors = useColors();
    const insets = useSafeAreaInsets();
    const paddingHorizontal = useReadableGutter(20);
    const stacked = useAccessibilityTextSize();
    const zone = useLedgerZone(db);
    const firstWeekday = useSetting("firstWeekday");
    const nowMs = useNow();
    const today = dayNumber(nowMs, zone);
    const { entryDays, nothingDays, streak } = useStreakDays(db, nowMs) ?? EMPTY;
    const [selected, setSelected] = useState<number | null>(null);
    /** Months before this one. */
    const [back, setBack] = useState(0);

    const entries = new Set(entryDays);
    const nothing = new Set(nothingDays);
    const kindOf = (day: number): DayKind | null => {
        if (entries.has(day)) {
            return "entries";
        }
        if (nothing.has(day) && day <= today) {
            return "nothing";
        }
        return streak.covered.has(day) ? "covered" : null;
    };

    const openDay = (day: number) =>
        router.dismissTo({ params: { day: dayNumberKey(day), opened: String(Date.now()) }, pathname: "/" });

    return (
        <>
            <ScreenHeader title={t("streak.title")} />
            <ScrollView
                className="bg-background"
                contentContainerStyle={{ paddingBottom: insets.bottom + 24, paddingHorizontal }}
                contentInsetAdjustmentBehavior="automatic"
            >
                <View className="flex-row flex-wrap items-center justify-between gap-x-3 gap-y-2 pt-3 pb-4">
                    <SwapLabel swapKey={streak.current}>
                        <Text
                            accessibilityRole="header"
                            className="text-hero text-foreground font-sans-bold tracking-tight tabular-nums"
                            maxFontSizeMultiplier={1.6}
                        >
                            {streak.current === 0 ? t("streak.start") : t("streak.days", { count: streak.current })}
                        </Text>
                    </SwapLabel>
                    {streak.today === "entries" ? (
                        <View className="flex-row items-center gap-1.5">
                            <HugeiconsIcon color={colors.income} icon={Tick02Icon} size={16} strokeWidth={2.2} />
                            <Text className="text-income text-caption font-sans-semibold shrink">
                                {t("streak.todayCounted")}
                            </Text>
                        </View>
                    ) : (
                        <NothingSpentButton confirmed={streak.today === "nothing"} day={today} surface="streak" today />
                    )}
                </View>

                <View className={cn("border-border border-t pt-3.5", stacked ? "gap-3" : "flex-row")}>
                    {streak.since === null ? null : (
                        <Figure
                            label={t("streak.since")}
                            value={formatTargetDate(dayNumberStart(streak.since, zone), language, zone)}
                        />
                    )}
                    <Figure
                        className={streak.since === null || stacked ? undefined : "border-border border-l pl-4.5"}
                        label={t("streak.best")}
                        value={t("streak.days", { count: streak.best })}
                    />
                </View>

                <StreakCalendar
                    back={back}
                    firstDay={entryDays[0] ?? today}
                    firstWeekday={firstWeekday}
                    kindOf={kindOf}
                    nowMs={nowMs}
                    onBack={(next) => {
                        setBack(next);
                        setSelected(null);
                    }}
                    onDay={(day) => {
                        if (entries.has(day)) {
                            openDay(day);
                            return;
                        }
                        setSelected(day === selected ? null : day);
                    }}
                    selected={selected}
                    today={today}
                    zone={zone}
                >
                    {(counts) => (
                        <>
                            {selected === null || selected === today || entries.has(selected) ? null : (
                                <Animated.View
                                    className="flex-row flex-wrap items-center justify-between gap-2 pt-3"
                                    entering={ARRIVE}
                                    key={selected}
                                >
                                    <Text className="text-body text-foreground font-sans-semibold shrink">
                                        {formatDayTitle(
                                            dayNumberStart(selected, zone),
                                            new Date(nowMs),
                                            language,
                                            zone
                                        )}
                                    </Text>
                                    <NothingSpentButton
                                        confirmed={nothing.has(selected)}
                                        day={selected}
                                        surface="streak"
                                        today={false}
                                    />
                                </Animated.View>
                            )}
                            <Animated.View className="pt-5" layout={SETTLE}>
                                {LEGEND.map(({ kind, label }) => (
                                    <View
                                        accessible
                                        className="border-border min-h-11 flex-row items-center gap-3 border-b py-2"
                                        key={kind}
                                    >
                                        <DayMark kind={kind} legend />
                                        <View className={cn("flex-1", stacked ? null : "flex-row gap-3")}>
                                            <Text
                                                className={cn(
                                                    "text-subtitle text-foreground font-sans-semibold",
                                                    stacked ? null : "flex-1"
                                                )}
                                            >
                                                {t(label)}
                                            </Text>
                                            <Text className="text-subtitle text-foreground font-sans-bold tabular-nums">
                                                {t("streak.days", { count: counts[kind] })}
                                            </Text>
                                        </View>
                                    </View>
                                ))}
                                <Text className="text-caption text-muted pt-4">{t("streak.rule")}</Text>
                            </Animated.View>
                        </>
                    )}
                </StreakCalendar>
            </ScrollView>
        </>
    );
}

function Figure({ className, label, value }: { className?: string; label: string; value: string }) {
    return (
        <View accessible className={cn("flex-1", className)}>
            <Text className="text-footnote text-muted font-sans-medium">{label}</Text>
            <Text className="text-headline text-foreground font-sans-bold tabular-nums">{value}</Text>
        </View>
    );
}
