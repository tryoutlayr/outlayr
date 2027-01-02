import ArrowLeft01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowLeft01Icon";
import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import type { IconSvgElement } from "@hugeicons/react-native";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { MonoLabel } from "@/components/mono-label";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { formatSpokenDay, monthLongTitle, weekdayColumn } from "@/domain/dates";
import { monthGrid } from "@/domain/month-grid";
import { dayNumber, dayNumberStart } from "@/domain/streak";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useColors } from "@/theme/use-colors";

import { DayMark } from "./day-mark";
import type { DayKind } from "./day-mark";

/** Seven columns leave no room past this. */
const CELL_TEXT_SCALE = 1.25;

interface StreakCalendarProps {
    /** Months before the current one. */
    back: number;
    /** What sits under the month, given how many of its days there are of each kind. */
    children: (counts: Record<DayKind, number>) => ReactNode;
    firstDay: number;
    firstWeekday: number;
    kindOf: (day: number) => DayKind | null;
    nowMs: number;
    onBack: (back: number) => void;
    onDay: (day: number) => void;
    selected: number | null;
    today: number;
    zone: LedgerZone;
}

export function StreakCalendar({
    back,
    children,
    firstDay,
    firstWeekday,
    kindOf,
    nowMs,
    onBack,
    onDay,
    selected,
    today,
    zone,
}: StreakCalendarProps) {
    const t = useTranslation();
    const { language } = useLanguage();
    const { at, parts } = zonedCalendar(zone);
    const now = parts(nowMs);
    const month = at(now.year, now.month - back, 1);
    const first = parts(dayNumberStart(firstDay, zone).getTime());
    const furthest = (now.year - first.year) * 12 + now.month - first.month;
    const title = monthLongTitle(month, language, zone);
    const weeks = monthGrid(month, firstWeekday, zone).map((week) =>
        week.map((date) => {
            const day = date === null ? null : dayNumber(date.getTime(), zone);
            return { day, kind: day === null ? null : kindOf(day) };
        })
    );
    const counts = { covered: 0, entries: 0, nothing: 0 };
    for (const { kind } of weeks.flat()) {
        if (kind !== null) {
            counts[kind] += 1;
        }
    }

    return (
        <>
            <View className="flex-row items-center justify-between pt-6">
                <Text accessibilityRole="header" className="text-headline text-foreground font-sans-bold shrink">
                    {`${title.charAt(0).toLocaleUpperCase()}${title.slice(1)} `}
                    <Text className="text-muted font-sans-medium">{parts(month.getTime()).year}</Text>
                </Text>
                <View className="-mr-2.5 flex-row">
                    <MonthArrow
                        enabled={back < furthest}
                        icon={ArrowLeft01Icon}
                        label={t("settings.upcoming.previousMonth")}
                        onPress={() => onBack(back + 1)}
                    />
                    <MonthArrow
                        enabled={back > 0}
                        icon={ArrowRight01Icon}
                        label={t("settings.upcoming.nextMonth")}
                        onPress={() => onBack(back - 1)}
                    />
                </View>
            </View>
            <View
                accessibilityElementsHidden
                className="border-border flex-row border-b pt-1 pb-1.5"
                importantForAccessibility="no-hide-descendants"
            >
                {Array.from({ length: 7 }, (_, index) => (firstWeekday - 1 + index) % 7).map((weekday) => (
                    <View className="flex-1 items-center" key={weekday}>
                        <MonoLabel maxFontSizeMultiplier={1.1} numberOfLines={1}>
                            {weekdayColumn(weekday, language)}
                        </MonoLabel>
                    </View>
                ))}
            </View>
            {weeks.map((week, row) => (
                <View className="flex-row" key={row}>
                    {week.map(({ day, kind }, column) =>
                        day === null ? (
                            <View className="flex-1" key={`gap-${column}`} />
                        ) : (
                            <DayCell
                                day={day}
                                key={day}
                                kind={kind}
                                onPress={() => onDay(day)}
                                selected={day === selected}
                                today={today}
                                zone={zone}
                            />
                        )
                    )}
                </View>
            ))}
            {children(counts)}
        </>
    );
}

interface DayCellProps {
    day: number;
    kind: DayKind | null;
    onPress: () => void;
    selected: boolean;
    today: number;
    zone: LedgerZone;
}

function DayCell({ day, kind, onPress, selected, today, zone }: DayCellProps) {
    const t = useTranslation();
    const { language } = useLanguage();
    const date = dayNumberStart(day, zone);
    const spoken = formatSpokenDay(date, language, zone);
    return (
        <Pressable
            accessibilityHint={kind === "entries" ? t("streak.showEntries") : undefined}
            accessibilityLabel={kind === null ? spoken : `${spoken}. ${t(`streak.${kind}`)}`}
            accessibilityRole="button"
            accessibilityState={{ disabled: day > today, selected }}
            className="min-h-11.5 flex-1 items-center justify-center active:opacity-60"
            disabled={day > today}
            onPress={onPress}
        >
            <Text
                className={cn(
                    "text-body tabular-nums",
                    kind === null ? "text-muted font-sans-medium" : "text-foreground font-sans-semibold",
                    day === today && "text-foreground font-sans-bold"
                )}
                maxFontSizeMultiplier={CELL_TEXT_SCALE}
            >
                {zonedCalendar(zone).parts(date.getTime()).date}
            </Text>
            <View className="h-[7px]">{kind === null ? null : <DayMark kind={kind} />}</View>
            {selected ? (
                <View
                    className="border-foreground absolute inset-x-1 inset-y-0.5 rounded-xl border-[1.5px]"
                    pointerEvents="none"
                />
            ) : null}
        </Pressable>
    );
}

interface MonthArrowProps {
    enabled: boolean;
    icon: IconSvgElement;
    label: string;
    onPress: () => void;
}

function MonthArrow({ enabled, icon, label, onPress }: MonthArrowProps) {
    const colors = useColors();
    return (
        <Pressable
            accessibilityLabel={label}
            accessibilityRole="button"
            accessibilityState={{ disabled: !enabled }}
            className={cn("size-11 items-center justify-center active:opacity-60", !enabled && "opacity-30")}
            disabled={!enabled}
            onPress={onPress}
        >
            <HugeiconsIcon color={colors.foreground} icon={icon} size={22} strokeWidth={2} />
        </Pressable>
    );
}
