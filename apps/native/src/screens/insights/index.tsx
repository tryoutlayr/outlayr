import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import * as Cause from "effect/Cause";
import { useRouter } from "expo-router";
import { use, useState } from "react";
import { Platform, ScrollView, View } from "react-native";

import { AmountsHiddenContext } from "@/components/amount-text";
import { MonoLabel } from "@/components/mono-label";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useSetting } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useNetWorth } from "@/data/accounts";
import { useGlobalCurrency } from "@/data/app-meta";
import { useInsights } from "@/data/use-insights";
import { useInsightsAnswers } from "@/data/use-insights-answers";
import { useNow } from "@/data/use-now";
import { BALANCES_ACCOUNTS } from "@/domain/balances";
import { monthLongTitle } from "@/domain/dates";
import type { InsightsCalendar, InsightsPeriod } from "@/domain/insights";
import type { Answers, HeadlineKind } from "@/domain/insights-answers";
import { recapRowVisible } from "@/domain/recap-month";
import type { TranslationKey } from "@/i18n/catalog";
import { useLanguage, useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import type { Language } from "@/i18n/languages";
import { useAddMenu } from "@/navigation/add-menu";
import { useWideScreen } from "@/navigation/screen-frame";
import { useGlassTabBar, useTabScroll } from "@/navigation/tab-bar";
import { SILENT } from "@/state/atom-command";
import { setNumberSettingCommand } from "@/state/settings-commands";
import { useAtomAction } from "@/state/use-atom-action";
import { useTourAutoStart } from "@/tour/use-tour-auto-start";
import { useTourScrollReveal } from "@/tour/use-tour-scroll-reveal";
import { useTourTarget } from "@/tour/use-tour-target";

import { paceTicks } from "./answers-ticks";
import { AnswerCards } from "./components/answer-cards";
import { AnswersPaceChart } from "./components/answers-pace-chart";
import { EverythingElse } from "./components/everything-else";
import type { EverythingRow } from "./components/everything-else";
import { InsightsEmpty } from "./components/insights-empty";
import { InsightsPad, PAD_CHART_HEIGHT } from "./components/insights-pad";
import { InsightsPeriodMenu } from "./components/insights-period-menu";
import { InsightsWide } from "./components/insights-wide";
import type { StayUnderLine } from "./components/insights-wide";
import { InsightsWindow } from "./components/insights-window";
import { RecapRow } from "./components/recap-row";
import { useMoney } from "./components/use-money";
import type { Money } from "./components/use-money";
import { WeekRecapRow } from "./components/week-recap-row";
import { periodOf } from "./periods";
import { usePadLayout } from "./use-pad-layout";

const ignoreMeasure = () => undefined;
/** A shorter plot than the phone's keeps the wide grid band closer to the fold. */
const WIDE_CHART_HEIGHT = 130;

const HEADLINE_KEYS = {
    asUsual: "insights.answers.asUsual",
    faster: "insights.answers.faster",
    less: "insights.answers.less",
    onTrack: "insights.answers.onTrack",
} as const satisfies Partial<Record<HeadlineKind, TranslationKey>>;

interface PeriodNames {
    bar: string;
    name: string;
}

function periodNames(
    period: InsightsPeriod,
    start: Date,
    label: string,
    calendar: InsightsCalendar,
    closed: boolean,
    language: Language,
    t: TranslateFn
): PeriodNames {
    if (period === "month" && calendar.firstDayOfMonth === 1) {
        const month = monthLongTitle(start, language, calendar.zone);
        return { bar: month, name: month };
    }
    if (closed) {
        return { bar: label, name: label };
    }
    switch (period) {
        case "week": {
            const week = t("insights.answers.thisWeek");
            return { bar: week, name: week };
        }
        case "month": {
            return { bar: t("insights.answers.thisMonth"), name: label };
        }
        default: {
            return { bar: t("insights.answers.thisYear"), name: label };
        }
    }
}

function headlineText(answers: Answers, period: InsightsPeriod, name: string, money: Money, t: TranslateFn): string {
    const { headline, spent } = answers;
    if (headline === "past") {
        const amount = money.exact(spent);
        return period === "week"
            ? t("insights.answers.pastWeek", { amount })
            : t("insights.answers.pastIn", { amount, period: name });
    }
    if (headline === "soFar") {
        return t("insights.answers.total", { amount: money.exact(spent) });
    }
    return t(HEADLINE_KEYS[headline]);
}

interface SubSentence {
    emphasis?: string;
    text: string;
}

function subSentence(answers: Answers, limit: number | null, money: Money, t: TranslateFn): SubSentence | null {
    const { forecast, spent, usualByNow } = answers;
    if (forecast == null) {
        if (usualByNow == null || usualByNow <= 0 || Math.round(Math.abs(spent - usualByNow)) === 0) {
            return null;
        }
        return {
            text: t(spent > usualByNow ? "insights.answers.pastMore" : "insights.answers.pastLess", {
                gap: money.rounded(Math.abs(spent - usualByNow)),
                usual: money.rounded(usualByNow),
            }),
        };
    }
    const pace = money.rounded(forecast);
    if (limit != null) {
        const over = forecast > limit;
        const gap = t(over ? "insights.answers.over" : "insights.answers.under", {
            amount: money.rounded(Math.abs(forecast - limit)),
        });
        const text = t("insights.answers.paceLimit", {
            gap,
            limit: money.exact(limit),
            pace,
        });
        return over ? { emphasis: gap, text } : { text };
    }
    if (usualByNow != null && usualByNow > 0) {
        return { text: t("insights.answers.paceUsual", { pace, usual: money.rounded(usualByNow) }) };
    }
    return { text: t("insights.answers.paceOnly", { pace }) };
}

function Sentence({ emphasis, text }: SubSentence) {
    const at = emphasis ? text.indexOf(emphasis) : -1;
    return (
        <Text className="text-subtitle text-muted pt-2">
            {emphasis && at !== -1 ? (
                <>
                    {text.slice(0, at)}
                    <Text className="font-sans-semibold text-danger">{emphasis}</Text>
                    {text.slice(at + emphasis.length)}
                </>
            ) : (
                text
            )}
        </Text>
    );
}

function KeepRow({ danger, label, value }: { danger?: boolean; label: string; value?: string }) {
    return (
        <View className="border-border mt-4 flex-row items-baseline justify-between gap-3 border-y py-3">
            <Text
                className={
                    danger
                        ? "font-sans-medium text-subtitle text-danger shrink"
                        : "font-sans-medium text-subtitle text-foreground shrink"
                }
            >
                {label}
            </Text>
            {value ? <Text className="font-sans-bold text-headline text-foreground tabular-nums">{value}</Text> : null}
        </View>
    );
}

export function Insights() {
    const db = useDatabase();
    const savePeriod = useAtomAction(
        setNumberSettingCommand,
        { onFailure: (cause) => console.error("Saving the insights period failed", Cause.squash(cause)) },
        SILENT
    );
    const t = useTranslation();
    const { language } = useLanguage();
    const router = useRouter();
    const wide = useWideScreen();
    const pad = usePadLayout();
    // iOS hides the bar title beside the pad's columns; Android's app bar keeps it, so the page doesn't repeat it.
    const padTitle = pad && Platform.OS === "ios" ? t("insights.title") : undefined;
    const currency = useGlobalCurrency(db);
    const money = useMoney(currency);
    const nowMs = useNow();
    const { series: netWorth } = useNetWorth(db, nowMs);

    const incomeTracking = useSetting("incomeTracking");
    const period = periodOf(useSetting("insightsTimeFrame"));

    const [offset, setOffset] = useState(0);
    const result = useInsights(db, nowMs, period, "spent", offset);
    const { calendar } = result;
    const answered = useInsightsAnswers(db, nowMs, period, offset, calendar);
    const { onScroll, reveal, scrollRef } = useTourScrollReveal();
    const tabScroll = useTabScroll("insights", (y) => scrollRef.current?.scrollTo({ animated: true, y }));
    const everything = useTourTarget("insights.everything", 22, reveal);
    // The empty state renders without `EverythingElse`, so the spotlight waits for a real ledger.
    const empty = !result.hasHistory && offset === 0;
    useTourAutoStart("insights", result.hasHistory);
    const docked = useGlassTabBar();
    useAddMenu("log");

    const selectPeriod = (value: number) => {
        setOffset(0);
        savePeriod({ db, key: "insightsTimeFrame", value });
    };

    const { answers, progress, limit, stayUnder } = answered;
    const names = periodNames(period, result.start, result.label, calendar, progress.closed, language, t);
    const hidden = use(AmountsHiddenContext);

    const span = progress.closed ? names.name : t("insights.answers.eyebrow", { period: names.name });
    const headlineHasSpent = answers.headline === "past" || answers.headline === "soFar";
    const eyebrowBase = headlineHasSpent ? span : `${span} · ${money.exact(answers.spent)}`;
    const eyebrow = result.exact || hidden ? eyebrowBase : `${eyebrowBase} · ${currency}?`;
    const sub = subSentence(answers, limit, money, t);

    const openBreakdown = () => router.push({ params: { offset: String(offset) }, pathname: "/insights/breakdown" });
    const worth = netWorth.at(-1);
    const rows: EverythingRow[] = [
        {
            id: "categories",
            label: t("insights.answers.allCategories"),
            onPress: openBreakdown,
            value: String(result.breakdown.filter((entry) => entry.amount !== 0).length),
        },
        ...(incomeTracking
            ? [
                  {
                      id: "income",
                      label: t("insights.answers.incomeNet"),
                      onPress: () => router.push(`/insights/cash-flow?offset=${offset}`),
                      tone: result.net < 0 ? ("danger" as const) : ("income" as const),
                      value: money.net(result.net),
                  },
              ]
            : []),
        {
            id: "byDay",
            label: t(period === "year" ? "insights.chart.byMonth" : "insights.chart.byDay"),
            onPress: openBreakdown,
            value: t(period === "year" ? "insights.widget.perMonth" : "insights.widget.perDay", {
                amount: money.rounded(result.measureAverage),
            }),
        },
        ...(worth
            ? [
                  {
                      id: "netWorth",
                      label: t("insights.netWorth.heading"),
                      onPress: () => router.navigate(BALANCES_ACCOUNTS),
                      value: money.balance(worth.value),
                  },
              ]
            : []),
        {
            id: "plan",
            label: t("budgets.plan.action.plan", { year: zonedCalendar(calendar.zone).parts(nowMs).year }),
            onPress: () => router.push("/insights/plan"),
        },
    ];

    const showRecap = recapRowVisible(new Date(nowMs), calendar.zone);
    const headline = headlineText(answers, period, names.name, money, t);
    let stayUnderLine: StayUnderLine | null = null;
    if (stayUnder?.kind === "perDay") {
        stayUnderLine = {
            danger: false,
            label: t("insights.answers.stayUnder"),
            value: t("insights.widget.perDay", { amount: money.rounded(stayUnder.perDay) }),
        };
    } else if (stayUnder?.kind === "over") {
        stayUnderLine = {
            danger: true,
            label: t("insights.answers.overLimit", { amount: money.rounded(stayUnder.over) }),
        };
    }
    const subLine = sub ? <Sentence {...sub} /> : null;
    const chartHeight = wide ? WIDE_CHART_HEIGHT : undefined;
    const cardLayout = wide ? "grid" : "column";
    const chart = (
        <AnswersPaceChart
            cumulative={answers.cumulative}
            days={progress.days}
            forecast={answers.forecast}
            forecastLabel={answers.forecast == null ? null : `≈ ${money.rounded(answers.forecast)}`}
            height={pad ? PAD_CHART_HEIGHT : chartHeight}
            limit={limit}
            limitLabel={limit == null ? null : t("insights.answers.chart.limit", { amount: money.rounded(limit) })}
            ticks={paceTicks(period, progress.window, progress.days, language)}
            todayLabel={t("insights.answers.chart.today")}
        />
    );
    const cards = (
        <AnswerCards
            cards={answers.cards}
            context={{
                barName: names.bar,
                budgetIds: answered.budgetIds,
                calendar,
                categories: result.categoriesById,
                closed: progress.closed,
                code: currency,
                db,
                nowMs,
                offset,
                period,
                schedules: result.schedules,
                subscriptions: answered.subscriptions,
                window: progress.window,
            }}
            layout={pad ? "stack" : cardLayout}
        />
    );
    const windowStepper = (
        <InsightsWindow
            atCurrent={result.atCurrent}
            atEarliest={result.atEarliest}
            label={result.label}
            onOffset={setOffset}
        />
    );
    const smallerScreen = wide ? (
        <InsightsWide
            cards={cards}
            chart={chart}
            everythingRef={everything}
            eyebrow={eyebrow}
            headline={headline}
            nowMs={nowMs}
            recapVisible={showRecap}
            rows={rows}
            stayUnder={stayUnderLine}
            sub={subLine}
            window={windowStepper}
        />
    ) : (
        <>
            <View className="px-5">
                <WeekRecapRow nowMs={nowMs} />
                {showRecap ? <RecapRow nowMs={nowMs} /> : null}
                <View className="flex-row flex-wrap gap-2">{windowStepper}</View>

                <View className="pt-3.5">
                    <MonoLabel numberOfLines={1}>{eyebrow}</MonoLabel>
                    <Text
                        accessibilityRole="header"
                        className="font-sans-bold text-foreground pt-1 text-[26px] leading-8 tracking-tight"
                    >
                        {headline}
                    </Text>
                    {subLine}
                </View>

                <View className="pt-4">{chart}</View>

                {stayUnderLine ? (
                    <KeepRow danger={stayUnderLine.danger} label={stayUnderLine.label} value={stayUnderLine.value} />
                ) : null}
            </View>

            <View className="gap-2.5 px-5 pt-5">{cards}</View>

            <View className="px-5" ref={everything}>
                <EverythingElse rows={rows} />
            </View>
        </>
    );

    const populated = pad ? (
        <InsightsPad
            cards={cards}
            chart={chart}
            everythingRef={everything}
            eyebrow={eyebrow}
            headline={headline}
            nowMs={nowMs}
            recapVisible={showRecap}
            rows={rows}
            stayUnder={stayUnderLine}
            sub={subLine}
            title={padTitle}
            window={windowStepper}
        />
    ) : (
        smallerScreen
    );
    return (
        <>
            <InsightsPeriodMenu
                measure="spent"
                measures={[]}
                onMeasure={ignoreMeasure}
                onSelect={selectPeriod}
                period={period}
            />

            <ScrollView
                className="bg-background"
                contentContainerClassName={cn(wide && "px-6", docked ? "pb-20" : "pb-6")}
                contentInsetAdjustmentBehavior="automatic"
                {...tabScroll}
                onScroll={(event) => {
                    onScroll(event);
                    tabScroll.onScroll?.(event);
                }}
                ref={scrollRef}
                scrollEventThrottle={16}
                showsVerticalScrollIndicator={false}
            >
                {empty ? (
                    <InsightsEmpty eyebrow={span} period={period} title={padTitle} window={windowStepper} />
                ) : (
                    populated
                )}
            </ScrollView>
        </>
    );
}
