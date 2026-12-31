import ArrowLeft01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowLeft01Icon";
import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import Tick02Icon from "@hugeicons-pro/core-stroke-rounded/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import type { IconSvgElement } from "@hugeicons/react-native";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import { useTheme } from "panelui-native/theme";
import { createRef, use, useState } from "react";
import type { ComponentProps, ComponentRef, RefObject } from "react";
import { Pressable, View } from "react-native";
import { useCSSVariable } from "uniwind";

import { AmountsHiddenContext } from "@/components/amount-text";
import { PageCurl } from "@/components/page-curl/page-curl";
import { usePageTurn } from "@/components/page-curl/use-page-turn";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import type { UpcomingEntry } from "@/data/upcoming-merge";
import { entriesByDay } from "@/data/upcoming-month";
import type { UpcomingMonth } from "@/data/upcoming-month";
import { formatSpokenDay, monthAbbrevTitle, monthLongTitle, weekdayShort } from "@/domain/dates";
import { entryTitle } from "@/domain/entry-title";
import { formatAmount } from "@/domain/money";
import { monthGrid } from "@/domain/month-grid";
import { useTitleLineHeight } from "@/hooks/use-accessibility-text-size";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useHaptics } from "@/lib/use-haptics";
import { PaymentTile } from "@/screens/settings/payment-tile";
import type { PaymentSources } from "@/screens/settings/payment-tile";
import { withAlpha } from "@/theme/shade";
import { useColors } from "@/theme/use-colors";

/** Six weeks of 44 pt rows. Shorter months share the same height, so the pad never changes size on a turn. */
const WEEKS_HEIGHT = 264;
const TILE = 28;
const DECK_HEIGHT = 24;
const DECK_GAP = 1.5;
const CORNER = 0.3;
/** A day with several charges deals its logos rightwards, into the room between the count and the day number. */
const DECK = [
    { left: 0, size: 24 },
    { left: 11, size: 20 },
    { left: 21, size: 16 },
] as const;
/** Seven columns leave no room past this; the list below repeats every charge at full text size. */
const CELL_TEXT_SCALE = 1.25;
const TITLE_TEXT_SCALE = 1.35;

type DayEntries = readonly { entry: UpcomingEntry; paid: boolean }[];

type CappedTextProps = ComponentProps<typeof Text> & { lineHeight: number; maxFontSizeMultiplier: number };

/** Android caps the letters at `maxFontSizeMultiplier` but not their line, which then outgrows the cell. */
function CappedText({ lineHeight, ...rest }: CappedTextProps) {
    return <Text {...rest} style={{ lineHeight: useTitleLineHeight(lineHeight) }} />;
}

/** The first charge in front, the next two peeking out to its right; the count covers everything behind the first. */
function DayTiles({ entries, sources }: { entries: DayEntries; sources: PaymentSources }) {
    const [first] = entries;
    if (first === undefined) {
        return null;
    }
    if (entries.length === 1) {
        return (
            <View className="bg-settings-card" style={{ borderRadius: TILE * CORNER }}>
                <PaymentTile entry={first.entry} size={TILE} sources={sources} />
            </View>
        );
    }
    const layers = DECK.flatMap((layer, index) => {
        const charge = entries[index];
        return charge === undefined ? [] : [{ ...layer, entry: charge.entry }];
    });
    const width = Math.max(...layers.map(({ left, size }) => left + size));
    return (
        <View style={{ height: DECK_HEIGHT, width }}>
            {layers.toReversed().map(({ entry, left, size }) => (
                <View
                    className="bg-settings-card border-settings-card absolute"
                    key={left}
                    style={{
                        borderRadius: size * CORNER + DECK_GAP,
                        borderWidth: DECK_GAP,
                        left: left - DECK_GAP,
                        top: (DECK_HEIGHT - size) / 2 - DECK_GAP,
                    }}
                >
                    <PaymentTile entry={entry} size={size} sources={sources} />
                </View>
            ))}
            {entries.length > 2 ? (
                <View
                    className="bg-foreground border-settings-card absolute h-4 min-w-4 items-center justify-center rounded-full border px-0.5"
                    style={{ right: -1, top: -10 }}
                >
                    <CappedText
                        className="text-eyebrow text-background font-sans-bold tabular-nums"
                        lineHeight={15}
                        maxFontSizeMultiplier={1}
                    >
                        {`+${entries.length - 1}`}
                    </CappedText>
                </View>
            ) : null}
        </View>
    );
}

interface DayCellProps {
    /** Under today, on the page of the month after it. */
    caption?: string;
    entries: DayEntries;
    label: string;
    number: string;
    onPress: () => void;
    past: boolean;
    selected: boolean;
    sources: PaymentSources;
    today: boolean;
}

function DayCell({ caption, entries, label, number, onPress, past, selected, sources, today }: DayCellProps) {
    const t = useTranslation();
    const colors = useColors();
    const settled = entries.length > 0 && entries.every(({ paid }) => paid);

    if (entries.length === 0) {
        return (
            <View
                accessibilityElementsHidden={!today}
                accessibilityLabel={today ? label : undefined}
                accessible={today}
                className="flex-1 items-center justify-center"
                importantForAccessibility={today ? "yes" : "no-hide-descendants"}
            >
                <View
                    className={cn(
                        "size-8 items-center justify-center rounded-full",
                        today && "bg-tint",
                        caption && "mb-2.5"
                    )}
                >
                    <CappedText
                        className={cn(
                            "text-body tabular-nums",
                            today && "text-background font-sans-bold",
                            !today && (past ? "text-muted" : "text-foreground")
                        )}
                        lineHeight={22}
                        maxFontSizeMultiplier={CELL_TEXT_SCALE}
                    >
                        {number}
                    </CappedText>
                </View>
                {caption ? (
                    <CappedText
                        className="text-eyebrow text-muted font-sans-bold absolute bottom-0"
                        lineHeight={15}
                        maxFontSizeMultiplier={1}
                        numberOfLines={1}
                    >
                        {caption}
                    </CappedText>
                ) : null}
            </View>
        );
    }

    return (
        <Pressable
            accessibilityHint={t("settings.upcoming.showDay")}
            accessibilityLabel={label}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            className="flex-1 items-center justify-center active:opacity-60"
            onPress={onPress}
        >
            <View className="h-10.5 w-11 items-center justify-center">
                <DayTiles entries={entries} sources={sources} />
                {settled ? (
                    <View
                        className="bg-foreground border-settings-card absolute size-4 items-center justify-center rounded-full border"
                        style={{ left: 2, top: 0 }}
                    >
                        <HugeiconsIcon color={colors.background} icon={Tick02Icon} size={10} strokeWidth={3} />
                    </View>
                ) : null}
                <View
                    className={cn("absolute rounded-full px-1", today ? "bg-tint" : "bg-settings-card")}
                    style={{ bottom: -2, right: -4 }}
                >
                    <CappedText
                        className={cn(
                            "text-eyebrow font-sans-bold tabular-nums",
                            today ? "text-background" : "text-foreground"
                        )}
                        lineHeight={15}
                        maxFontSizeMultiplier={1.1}
                    >
                        {number}
                    </CappedText>
                </View>
                {/* Last and wider than the badge, or the badge cuts the ring's corner. */}
                {selected ? (
                    <View
                        className="border-foreground absolute rounded-xl border-[1.5px]"
                        pointerEvents="none"
                        style={{ bottom: -4, left: -4, right: -7, top: -5 }}
                    />
                ) : null}
            </View>
        </Pressable>
    );
}

const NO_ENTRIES: DayEntries = [];
const NO_PRESS = () => undefined;

function PageArrow({ dim, icon }: { dim: boolean; icon: IconSvgElement }) {
    const colors = useColors();
    return (
        <View
            accessibilityElementsHidden
            className={cn("size-11 items-center justify-center", dim && "opacity-30")}
            importantForAccessibility="no-hide-descendants"
        >
            <HugeiconsIcon color={colors.foreground} icon={icon} size={20} strokeWidth={2.2} />
        </View>
    );
}

interface PageProps {
    currency: string;
    day: string | null;
    firstWeekday: number;
    first: boolean;
    last: boolean;
    month: UpcomingMonth;
    nowMs: number;
    onDay: (day: string | null) => void;
    showCents: boolean;
    sources: PaymentSources;
    zone: LedgerZone;
}

function MonthPage({
    currency,
    day,
    first,
    firstWeekday,
    last,
    month,
    nowMs,
    onDay,
    showCents,
    sources,
    zone,
}: PageProps) {
    const t = useTranslation();
    const { language } = useLanguage();
    const hidden = use(AmountsHiddenContext);
    const { addLocalDays, dayKey, parts } = zonedCalendar(zone);
    const weeks = monthGrid(month.month, firstWeekday, zone);
    const byDay = entriesByDay(month, zone);
    const todayKey = dayKey(nowMs);
    const title = t("settings.upcoming.monthYear", {
        month: monthLongTitle(month.month, language, zone),
        year: parts(month.month.getTime()).year,
    });
    const leading = weeks[0]?.filter((date) => date === null).length ?? 0;
    /** The day in an empty slot before the 1st, when that day is today. */
    const todayBefore = (row: number, column: number): Date | null => {
        if (row > 0 || column >= leading) {
            return null;
        }
        const date = new Date(addLocalDays(month.month.getTime(), column - leading));
        return dayKey(date.getTime()) === todayKey ? date : null;
    };

    const labelOf = (date: Date, entries: DayEntries, isToday: boolean) => {
        const spoken = formatSpokenDay(date, language, zone);
        const charges = entries.map(({ entry, paid }) => {
            const source = entry.kind === "due" ? entry.due : entry.transaction;
            const name = entry.kind === "due" ? entry.due.name : entryTitle(entry.transaction, t);
            let state = t(paid ? "settings.upcoming.paid" : "settings.upcoming.due");
            if (entry.kind === "transaction" && entry.transaction.transferId === entry.transaction.id) {
                state = t("runway.detail.transfer");
            } else if (source.income) {
                state = t("common.income");
            }
            const amount = hidden
                ? t("log.amounts.hidden")
                : formatAmount(source.amount, source.currency ?? currency, showCents, language);
            return [name, amount, state === name ? null : state].filter(Boolean).join(", ");
        });
        return [isToday ? `${t("common.today")}, ${spoken}` : spoken, ...charges].join(". ");
    };

    return (
        <View className="bg-settings-card rounded-[20px] px-3 pb-2.5" style={{ borderCurve: "continuous" }}>
            <View className="h-14 flex-row items-center justify-between">
                {/* The arrows are drawn here so they turn with the paper; the buttons sit above every page and keep
                    focus. */}
                <PageArrow dim={first} icon={ArrowLeft01Icon} />
                <CappedText
                    accessibilityRole="header"
                    adjustsFontSizeToFit
                    className="text-subtitle font-sans-bold text-foreground flex-1 text-center"
                    lineHeight={21}
                    maxFontSizeMultiplier={TITLE_TEXT_SCALE}
                    numberOfLines={1}
                >
                    {title.charAt(0).toLocaleUpperCase() + title.slice(1)}
                </CappedText>
                <PageArrow dim={last} icon={ArrowRight01Icon} />
            </View>
            <View accessibilityElementsHidden className="flex-row" importantForAccessibility="no-hide-descendants">
                {Array.from({ length: 7 }, (_, index) => (firstWeekday - 1 + index) % 7).map((weekday) => (
                    <CappedText
                        className="text-caption text-muted font-sans-bold flex-1 text-center"
                        key={weekday}
                        lineHeight={19}
                        maxFontSizeMultiplier={1.1}
                        numberOfLines={1}
                    >
                        {weekdayShort(weekday, language)}
                    </CappedText>
                ))}
            </View>
            <View className="pt-1" style={{ height: WEEKS_HEIGHT + 4 }}>
                {weeks.map((week, row) => (
                    <View className="flex-1 flex-row" key={row}>
                        {week.map((date, column) => {
                            if (date === null) {
                                const today = todayBefore(row, column);
                                return today === null ? (
                                    <View className="flex-1" key={`gap-${column}`} />
                                ) : (
                                    <DayCell
                                        caption={monthAbbrevTitle(today, language, zone)}
                                        entries={NO_ENTRIES}
                                        key="today"
                                        label={labelOf(today, NO_ENTRIES, true)}
                                        number={String(parts(today.getTime()).date)}
                                        onPress={NO_PRESS}
                                        past={false}
                                        selected={false}
                                        sources={sources}
                                        today
                                    />
                                );
                            }
                            const key = dayKey(date.getTime());
                            const entries = byDay.get(key) ?? [];
                            const isToday = key === todayKey;
                            return (
                                <DayCell
                                    entries={entries}
                                    key={key}
                                    label={labelOf(date, entries, isToday)}
                                    number={String(parts(date.getTime()).date)}
                                    onPress={() => onDay(key === day ? null : key)}
                                    past={key < todayKey}
                                    selected={key === day}
                                    sources={sources}
                                    today={isToday}
                                />
                            );
                        })}
                    </View>
                ))}
            </View>
        </View>
    );
}

function channels(hex: string): number[] {
    return [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255);
}

interface UpcomingCalendarProps extends PaymentSources {
    currency: string;
    day: string | null;
    firstWeekday: number;
    months: readonly UpcomingMonth[];
    nowMs: number;
    onDay: (day: string | null) => void;
    /** The turned page has cleared the figures above, or the month changed with no turn at all. */
    onClear: (index: number) => void;
    /** The turned page has landed. */
    onMonth: (index: number) => void;
    /** The month was asked for; the turn is only starting. */
    onTurn: (index: number) => void;
    showCents: boolean;
    zone: LedgerZone;
}

export function UpcomingCalendar({
    accountsById,
    currency,
    day,
    firstWeekday,
    identities,
    months,
    nowMs,
    onClear,
    onDay,
    onMonth,
    onTurn,
    showCents,
    zone,
}: UpcomingCalendarProps) {
    const t = useTranslation();
    const haptics = useHaptics();
    const colors = useColors();
    const dark = useTheme().theme === "dark";
    const [size, setSize] = useState<{ height: number; width: number } | null>(null);
    const [target, setTarget] = useState(0);
    const [refs] = useState(() => new Map<number, RefObject<ComponentRef<typeof View> | null>>());
    const refOf = (index: number) => {
        const held = refs.get(index) ?? createRef<ComponentRef<typeof View>>();
        refs.set(index, held);
        return held;
    };
    const { page, sheet, turn, turnTo } = usePageTurn({ onClear, onRest: onMonth, pageRef: refOf });
    const last = months.length - 1;
    // SAFETY: declared as hex in every theme of `global.css`.
    const ground = useCSSVariable("--settings-card") as string;
    const pressWash = withAlpha(colors.foreground, 0.08);

    const go = (step: number) => {
        const next = target + step;
        haptics("light");
        setTarget(next);
        onTurn(next);
        turnTo(next);
    };

    return (
        // The rings stand above the page's edge.
        <View className="mt-2 mb-2.5">
            {/* The edges of the pages still to come. */}
            <View
                className="bg-border absolute inset-x-2 top-6 -bottom-1.5 rounded-[20px] opacity-50"
                style={{ borderCurve: "continuous" }}
            />
            <View
                className="bg-border absolute inset-x-1 top-6 -bottom-[3px] rounded-[20px]"
                style={{ borderCurve: "continuous" }}
            />
            {[page - 1, page + 1, page].map((index) => {
                const month = months[index];
                if (month === undefined) {
                    return null;
                }
                const onTop = index === page;
                return (
                    <View
                        accessibilityElementsHidden={!onTop}
                        className={onTop ? undefined : "absolute inset-x-0 top-0"}
                        collapsable={false}
                        importantForAccessibility={onTop ? "auto" : "no-hide-descendants"}
                        key={month.month.getTime()}
                        onLayout={
                            onTop
                                ? ({ nativeEvent: { layout } }) => {
                                      setSize((held) =>
                                          held?.height === layout.height && held.width === layout.width
                                              ? held
                                              : { height: layout.height, width: layout.width }
                                      );
                                  }
                                : undefined
                        }
                        // A day picked under the falling sheet would be dropped when it lands.
                        pointerEvents={onTop && sheet === null ? "auto" : "none"}
                        ref={refOf(index)}
                        style={{ zIndex: onTop ? 1 : 0 }}
                    >
                        <MonthPage
                            currency={currency}
                            day={day}
                            first={index === 0}
                            firstWeekday={firstWeekday}
                            last={index === last}
                            month={month}
                            nowMs={nowMs}
                            onDay={onDay}
                            showCents={showCents}
                            sources={{ accountsById, identities }}
                            zone={zone}
                        />
                    </View>
                );
            })}
            {size === null ? null : (
                <View className="absolute inset-0" pointerEvents="none" style={{ zIndex: 2 }}>
                    <PageCurl
                        back={channels(ground)}
                        dark={dark}
                        height={size.height}
                        sheet={sheet}
                        turn={turn}
                        width={size.width}
                    />
                </View>
            )}
            <View
                className="absolute inset-x-3 top-1.5 flex-row justify-between"
                pointerEvents="box-none"
                style={{ zIndex: 3 }}
            >
                <Pressable
                    accessibilityLabel={t("settings.upcoming.previousMonth")}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: target === 0 }}
                    className="size-11 rounded-full"
                    disabled={target === 0}
                    onPress={() => go(-1)}
                    style={({ pressed }) => (pressed ? { backgroundColor: pressWash } : undefined)}
                />
                <Pressable
                    accessibilityLabel={t("settings.upcoming.nextMonth")}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: target === last }}
                    className="size-11 rounded-full"
                    disabled={target === last}
                    onPress={() => go(1)}
                    style={({ pressed }) => (pressed ? { backgroundColor: pressWash } : undefined)}
                />
            </View>
        </View>
    );
}
