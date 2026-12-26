import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { useRouter } from "expo-router";
import { use, useState } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";

import { AmountsHiddenContext } from "@/components/amount-text";
import { ExpenseDrawing } from "@/components/expense-drawing";
import { Text } from "@/components/text";
import { useDatabase } from "@/contexts/local-data-context";
import { useGlobalCurrency } from "@/data/app-meta";
import { useExpenseContributions, usePerCategoryBudgets } from "@/data/budgets";
import { useCategoriesByNamespace } from "@/data/categories";
import type { Category } from "@/data/categories-core";
import { dayOfMonth, formatSpokenDay, weekdayShort } from "@/domain/dates";
import { sameTimeOnDay } from "@/domain/local-day";
import type { LogWeek } from "@/domain/log-week";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useLimitFlow } from "@/screens/balances/limit-flow";
import { entryHref } from "@/state/entry-params";

import { LogHeroNumber } from "./log-hero-number";
import { useFirstPullPending } from "./use-first-pull-pending";

interface FirstDaysProps {
    empty: boolean;
    week: LogWeek;
    nowMs: number;
    zone: LedgerZone;
    currency: string;
    showCents: boolean;
    onDay: (date: Date) => void;
}

const favorites = ["Coffee", "Transport", "Groceries", "Dining Out"];

export function FirstDays({ empty, week, nowMs, zone, currency, showCents, onDay }: FirstDaysProps) {
    const router = useRouter();
    const db = useDatabase();
    const t = useTranslation();
    const { language } = useLanguage();
    const short = useWindowDimensions().height < 740;
    const large = useAccessibilityTextSize();
    const hidden = use(AmountsHiddenContext);
    const categories = useCategoriesByNamespace(db, false);
    const [expanded, setExpanded] = useState(false);
    const calendar = zonedCalendar(zone);
    const today = calendar.startOfLocalDay(nowMs);
    const all = categories.flatMap((c) => [c, ...c.children]);
    const used = all
        .filter((c) => week.categoryTotals.has(c.id))
        .sort((a, b) => (week.categoryTotals.get(b.id) ?? 0) - (week.categoryTotals.get(a.id) ?? 0));
    const preferred = favorites.flatMap((name) => categories.filter((c) => c.preset === name));
    const choices = [...new Set([...preferred, ...categories])].slice(0, 4);
    const compact = !empty;
    const recent = used.length ? used : choices.slice(0, 2);
    const shortcuts = compact ? recent : choices;
    const items = expanded ? all : shortcuts;
    const syncing = useFirstPullPending(db);
    const firstEntry = empty && !syncing;
    function add(seed: Parameters<typeof entryHref>[0]) {
        setExpanded(false);
        const href = entryHref(seed);
        router.push({ ...href, params: { ...href.params, emptyLog: firstEntry ? "1" : undefined } });
    }
    const grid = !compact && !expanded && !large;
    const size = short ? 60 : 76;
    return (
        <View
            className={
                short || large
                    ? "w-full max-w-[520px] gap-2 self-center py-2"
                    : "w-full max-w-[520px] gap-4 self-center py-4"
            }
        >
            <View className="border-border flex-row border-b pb-3">
                {week.days.map((day) => {
                    const date = new Date(day.start);
                    const first = all.find((c) => c.id === day.firstExpenseCategoryId);
                    const current = day.start === today;
                    const future = day.start > today;
                    return (
                        <Pressable
                            key={day.start}
                            accessibilityRole="button"
                            accessibilityLabel={formatSpokenDay(date, language, zone)}
                            accessibilityState={{ disabled: future, selected: current }}
                            disabled={future}
                            onPress={() =>
                                day.entries
                                    ? onDay(date)
                                    : add(current ? {} : { date: sameTimeOnDay(date, new Date(nowMs), zone) })
                            }
                            className="min-h-14 flex-1 items-center gap-1 active:opacity-60"
                        >
                            <Text
                                maxFontSizeMultiplier={1.3}
                                numberOfLines={1}
                                adjustsFontSizeToFit
                                className={
                                    current
                                        ? "text-tint font-sans-bold text-footnote"
                                        : "text-muted font-sans-medium text-footnote"
                                }
                            >
                                {weekdayShort(calendar.parts(day.start).weekday, language)}
                            </Text>
                            <Text
                                maxFontSizeMultiplier={1.4}
                                className={
                                    current
                                        ? "text-tint text-body font-sans-bold"
                                        : "text-foreground text-body font-sans-semibold"
                                }
                            >
                                {dayOfMonth(date, language, zone)}
                            </Text>
                            <View className="h-7 justify-center">
                                {first ? <ExpenseDrawing category={first} size={26} /> : null}
                                {!first && day.entries > 0 ? <View className="bg-tint size-2 rounded-full" /> : null}
                                {current && !day.entries ? (
                                    <Text className="text-tint font-sans-bold text-body">+</Text>
                                ) : null}
                            </View>
                        </Pressable>
                    );
                })}
            </View>
            {week.spent > 0 ? (
                <View>
                    <Text className="text-muted text-subtitle">{t("log.start.spent")}</Text>
                    <LogHeroNumber magnitude={week.spent} code={currency} showCents={showCents} positive={false} />
                </View>
            ) : null}
            {empty ? (
                <View className="gap-1">
                    <Text className="text-foreground font-sans-bold text-title">{t("log.start.what")}</Text>
                    <Text className="text-muted text-subtitle">
                        {t(syncing ? "settings.sync.on" : "log.start.pick")}
                    </Text>
                </View>
            ) : null}
            <View className={grid ? "flex-row flex-wrap" : "gap-1"}>
                {items.map((c) => {
                    const spent = week.categoryTotals.get(c.id);
                    return (
                        <Pressable
                            key={c.id}
                            accessibilityRole="button"
                            accessibilityLabel={c.name ?? undefined}
                            testID={`first-category-${c.preset ?? c.id}`}
                            onPress={() => add({ categoryId: c.id })}
                            className={
                                grid
                                    ? "w-1/2 items-center gap-1 py-2 active:opacity-60"
                                    : "flex-row items-center gap-3 py-2 active:opacity-60"
                            }
                        >
                            <ExpenseDrawing category={c} size={grid ? size : 40} />
                            <View className={grid ? "px-1" : "flex-1 gap-1"}>
                                <View className="flex-row flex-wrap items-center justify-between gap-x-2">
                                    <Text className="text-foreground text-body font-sans-semibold shrink">
                                        {c.name}
                                    </Text>
                                    {!hidden && spent !== undefined && used.length > 1 ? (
                                        <Text className="text-foreground font-sans-semibold text-body tabular-nums">
                                            {Math.round((100 * spent) / week.spent)}%
                                        </Text>
                                    ) : null}
                                </View>
                                {!hidden && spent !== undefined && used.length > 1 ? (
                                    <View className="bg-border h-1.5 overflow-hidden rounded-full">
                                        <View
                                            className="h-full rounded-full"
                                            style={{
                                                width: `${(100 * spent) / week.spent}%`,
                                                backgroundColor: c.color,
                                            }}
                                        />
                                    </View>
                                ) : null}
                            </View>
                            {grid || expanded ? null : <Text className="text-tint text-title">+</Text>}
                        </Pressable>
                    );
                })}
            </View>
            <View className="flex-row flex-wrap items-center justify-evenly gap-x-3">
                {!expanded && used.length === 1 && used[0] && !used[0].parentId ? (
                    <FirstLimit category={used[0]} nowMs={nowMs} />
                ) : null}
                {all.length > shortcuts.length ? (
                    <Pressable
                        accessibilityRole="button"
                        className="min-h-12 items-center justify-center active:opacity-60"
                        onPress={() => setExpanded(!expanded)}
                    >
                        <Text className="text-tint font-sans-semibold text-body">
                            {t(expanded ? "log.start.less" : "insights.answers.allCategories")}
                        </Text>
                    </Pressable>
                ) : null}
            </View>
            {all.length === 0 ? (
                <Pressable
                    accessibilityRole="button"
                    onPress={() => add({})}
                    className="min-h-12 items-center justify-center"
                >
                    <Text className="text-tint text-body">{t("log.start.add")}</Text>
                </Pressable>
            ) : null}
            {compact ? null : (
                <Pressable
                    accessibilityRole="button"
                    onPress={() => router.push("/import")}
                    className="min-h-12 items-center justify-center"
                >
                    <Text
                        className={
                            large ? "text-muted text-body max-w-[60%] text-center" : "text-muted text-body text-center"
                        }
                    >
                        {t("log.empty.import")}
                    </Text>
                </Pressable>
            )}
        </View>
    );
}

function FirstLimit({ category, nowMs }: { category: Category; nowMs: number }) {
    const db = useDatabase();
    const t = useTranslation();
    const currency = useGlobalCurrency(db);
    const contributions = useExpenseContributions(db, nowMs);
    const allBudgets = usePerCategoryBudgets(db, nowMs, contributions);
    const limits = useLimitFlow({ allBudgets, contributions, currency, nowMs });
    if (allBudgets.some((budget) => budget.categoryId === category.id)) {
        return null;
    }
    return (
        <>
            <Pressable
                accessibilityRole="button"
                onPress={() => limits.selectCategory(category)}
                className="min-h-12 items-center justify-center active:opacity-60"
            >
                <Text className="text-tint font-sans-semibold text-body">{t("balances.category.addLimit")}</Text>
            </Pressable>
            {limits.sheets}
        </>
    );
}
