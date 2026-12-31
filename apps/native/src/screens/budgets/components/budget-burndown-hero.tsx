import type { ExpenseContribution } from "@outlayr/money/budget-spent";
import { BUDGET_TYPE } from "@outlayr/money/budget-window";
import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";
import { use, useState } from "react";
import { View } from "react-native";
import type { LayoutChangeEvent } from "react-native";
import { GestureDetector, useTapGesture } from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";

import { AmountsHiddenContext, HeroNumber } from "@/components/amount-text";
import { MeasureStrip } from "@/components/import-sheet/measure-strip";
import type { MeasureStripCell } from "@/components/import-sheet/measure-strip";
import { MonoLabel } from "@/components/mono-label";
import { Text } from "@/components/text";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import type { MainBudgetView } from "@/data/budgets";
import { useLedgerZone } from "@/data/ledger-zone";
import { budgetDay } from "@/domain/budget-burndown";
import type { Burndown } from "@/domain/budget-burndown";
import { budgetPeriodPhrase, budgetTimeLeftLabel, leftPerDay } from "@/domain/budget-math";
import { burndownVerdict } from "@/domain/budget-verdict";
import { monthAbbrev } from "@/domain/dates";
import { formatAmount } from "@/domain/money";
import { useLanguage, useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import type { Language } from "@/i18n/languages";
import { useScreenSize } from "@/navigation/screen-frame";

import { BudgetBurndownChart } from "./budget-burndown-chart";
import { BudgetDaySlots } from "./budget-day-slots";

const BLEED = 8;

interface BudgetBurndownHeroProps {
    budget: MainBudgetView;
    burndown: Burndown | null;
    contributions: readonly ExpenseContribution[];
    currency: string;
    dominant?: { name: string; share: number } | null;
    nowMs: number;
    onPress: () => void;
}

const SERIF = "InstrumentSerif_400Regular";

const CHART_HEIGHT = 168;

export function formatDayMonth(date: Date, language: Language, zone = DEVICE_ZONE): string {
    return `${zonedCalendar(zone).parts(date.getTime()).date} ${monthAbbrev(date, language, zone)}`;
}

function heroCopy({
    budget,
    balanceLabel,
    mark,
    over,
    period,
    scrubLabel,
    unconverted,
    t,
}: {
    budget: MainBudgetView;
    balanceLabel: string;
    mark: string | null;
    over: boolean;
    period: string;
    scrubLabel: string | null;
    unconverted: boolean;
    t: TranslateFn;
}) {
    let status: string | null = null;
    if (!unconverted) {
        status = over ? t("budgets.hero.overBudget") : t("budgets.hero.leftPeriod", { period });
    }
    let footnote: string | null = status;
    if (scrubLabel !== null) {
        footnote = status === null ? scrubLabel : t("budgets.hero.onDate", { date: scrubLabel, label: status });
    }
    let accessibilityLabel: string;
    if (unconverted) {
        accessibilityLabel = [budget.name, balanceLabel, mark].filter(Boolean).join(", ");
    } else {
        const amount = `${balanceLabel}${mark === null ? "" : ` ${mark}`}`;
        accessibilityLabel = over
            ? t("budgets.hero.a11yOver", { amount, name: budget.name })
            : t("budgets.hero.a11yLeft", { amount, name: budget.name, period });
    }
    return { accessibilityLabel, footnote };
}

export function BudgetBurndownHero({
    budget,
    burndown,
    contributions,
    dominant,
    currency,
    onPress,
    nowMs,
}: BudgetBurndownHeroProps) {
    const { showCents } = useDisplaySettings().state;
    const t = useTranslation();
    const { language } = useLanguage();
    const hidden = use(AmountsHiddenContext);
    const { width: screenWidth } = useScreenSize();
    const [measured, setMeasured] = useState(0);
    const [scrubDay, setScrubDay] = useState<number | null>(null);

    const now = new Date(nowMs);
    const period = t(budgetPeriodPhrase(budget.type));
    const isDay = budget.type === BUDGET_TYPE.day;
    const unconverted = !budget.exact && budget.limit === 0;
    const mark = budget.exact || hidden ? null : `${currency}?`;
    const figureCurrency = unconverted ? (budget.currency ?? currency) : currency;
    const showChart = burndown != null && !isDay && !unconverted;

    const scrubbed = scrubDay == null ? null : (burndown?.points[scrubDay - 1] ?? null);
    let balance = budget.leftover;
    if (unconverted) {
        balance = budget.storedLimit;
    } else if (scrubbed) {
        const { balance: scrubbedBalance } = scrubbed;
        balance = scrubbedBalance;
    }
    const over = !unconverted && balance < 0;
    const scrubLabel = scrubbed
        ? formatDayMonth(budgetDay(budget.window, scrubbed.day), language, budget.window.zone)
        : null;

    const balanceLabel = formatAmount(Math.abs(balance), figureCurrency, showCents, language);
    const perDay = unconverted || budget.leftover < 0 ? null : leftPerDay(budget.leftover, budget.window, now);
    const measures: MeasureStripCell[] = [
        {
            figure: unconverted
                ? formatAmount(budget.storedLimit, figureCurrency, false, language)
                : formatAmount(budget.amount, currency, false, language),
            key: "limit",
            label: t("budgets.measure.limit"),
        },
        {
            figure: formatAmount(budget.spent, currency, false, language),
            key: "spent",
            label: t("budgets.measure.spent"),
        },
    ];
    if (perDay !== null) {
        measures.push({
            figure: formatAmount(perDay, currency, perDay < 10, language),
            key: "perDay",
            label: t("budgets.measure.perDay"),
        });
    }

    const { accessibilityLabel, footnote } = heroCopy({
        balanceLabel,
        budget,
        mark,
        over,
        period,
        scrubLabel,
        t,
        unconverted,
    });

    const chartWidth = measured > 0 ? measured + BLEED * 2 : screenWidth - 24;

    const openDetail = useTapGesture({
        onDeactivate: (event) => {
            "worklet";
            if (!event.canceled) {
                scheduleOnRN(onPress);
            }
        },
    });

    const onLayout = (event: LayoutChangeEvent) => {
        setMeasured(event.nativeEvent.layout.width);
    };

    return (
        <View>
            {/* A tap gesture, not a Pressable: RN's responder cannot arbitrate with the chart's RNGH pan,
                which would claim every touch and stop the card opening. */}
            <GestureDetector gesture={openDetail}>
                <View accessibilityLabel={accessibilityLabel} accessibilityRole="button">
                    <View onLayout={onLayout}>
                        <View className="flex-row flex-wrap items-baseline justify-between gap-x-3">
                            <MonoLabel>{t("budgets.hero.eyebrow", { period: period.toUpperCase() })}</MonoLabel>
                            <MonoLabel>
                                {scrubLabel
                                    ? scrubLabel.toUpperCase()
                                    : budgetTimeLeftLabel(budget.window, budget.type, now, t).toUpperCase()}
                            </MonoLabel>
                        </View>

                        <View className="flex-row items-baseline gap-2 pt-2">
                            <HeroNumber
                                amount={Math.abs(balance)}
                                code={figureCurrency}
                                showCents={showCents}
                                sign=""
                                size={40}
                                toneClass={over ? "text-over-budget" : "text-foreground"}
                            />
                            {mark === null ? null : (
                                <Text className="text-subtle text-label font-sans-semibold">{mark}</Text>
                            )}
                        </View>
                        {footnote === null ? null : <Text className="text-footnote text-muted pt-0.5">{footnote}</Text>}
                    </View>

                    {showChart && burndown ? (
                        <View className="pt-4" style={{ marginHorizontal: -BLEED }}>
                            <BudgetBurndownChart
                                burndown={burndown}
                                height={CHART_HEIGHT}
                                limit={budget.amount}
                                onScrub={setScrubDay}
                                scrubValue={[balanceLabel, mark, footnote].filter(Boolean).join(" ")}
                                width={chartWidth}
                            />
                        </View>
                    ) : null}

                    {isDay && !unconverted ? (
                        <BudgetDaySlots
                            contributions={contributions}
                            currency={currency}
                            limit={budget.amount}
                            nowMs={nowMs}
                            window={budget.window}
                        />
                    ) : null}

                    {/* Ruled like the Log's own head. */}
                    <View className="pt-3.5">
                        <MeasureStrip cells={measures} className="border-b-0" />
                    </View>
                </View>
            </GestureDetector>

            {scrubbed || isDay || unconverted ? null : (
                <HeroVerdict burndown={burndown} currency={currency} dominant={dominant} />
            )}
        </View>
    );
}

export function HeroVerdict({
    burndown,
    currency,
    dominant,
}: {
    burndown: Burndown | null;
    currency: string;
    dominant?: { name: string; share: number } | null;
}) {
    const t = useTranslation();
    const { language } = useLanguage();
    const zone = useLedgerZone(useDatabase());
    const sentence = burndown ? burndownVerdict(burndown, currency, language, t, zone) : null;
    if (!sentence) {
        return null;
    }

    // A share under a fifth is not a culprit.
    const blame =
        dominant && dominant.share >= 0.2
            ? t("budgets.hero.verdictBlame", { name: dominant.name, percent: Math.round(dominant.share * 100) })
            : null;

    return (
        <Text
            className="text-foreground text-title px-1 pt-4 leading-snug"
            // Not a `font-serif` class: uniwind's theme already ships a `--font-serif`, and its generic stack wins.
            style={{ fontFamily: SERIF }}
        >
            {sentence}
            {blame ? ` ${blame}` : null}
        </Text>
    );
}
