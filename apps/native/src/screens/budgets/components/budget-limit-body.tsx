import type { ExpenseContribution } from "@outlayr/money/budget-spent";
import {
    lastMsBefore,
    leavesMoneyOut,
    purchasesToward,
    spentForCategory,
    spentForMain,
} from "@outlayr/money/budget-spent";
import { typicalSpend } from "@outlayr/money/budget-typical";
import { BUDGET_TYPE, budgetWindow, periodEnd, startOfPeriod } from "@outlayr/money/budget-window";
import type { BudgetWindow } from "@outlayr/money/budget-window";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import { useState } from "react";
import { Pressable, View } from "react-native";
import Animated from "react-native-reanimated";

import { AmountNumpad } from "@/components/amount-numpad";
import { HeroNumber } from "@/components/amount-text";
import { MonoLabel } from "@/components/mono-label";
import { Sentence } from "@/components/sentence/sentence";
import { revealEntering } from "@/components/sentence/sentence-motion";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useDatabase } from "@/contexts/local-data-context";
import { earliestDate } from "@/data/budgets";
import { useLedgerZone } from "@/data/ledger-zone";
import { buildBurndown } from "@/domain/budget-burndown";
import { suggestedLimit } from "@/domain/budget-limit-step";
import { budgetPeriodCadence, budgetWindowLabel } from "@/domain/budget-math";
import { monthLongTitle } from "@/domain/dates";
import { formatAmount, minorUnitsFor } from "@/domain/money";
import { numberToNumpad, numpadToNumber, wholeUnitsToNumpad } from "@/domain/numpad";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useHaptics } from "@/lib/use-haptics";

import { BudgetLimitPicker } from "./budget-limit-picker";
import { StatedScope, STATED } from "./budget-stated";
import { PeriodPills } from "./period-pills";
import { SheetCommitButton } from "./sheet-commit-button";

/** A null `categoryId` is the whole ledger. */
export interface LimitTarget {
    categoryId: string | null;
    color?: string | null;
    /** Set when no rate converts the limit, so `limit` is in this currency and not the ledger's. */
    currency?: string;
    emoji?: string | null;
    icon?: string | null;
    limit: number | null;
    name: string;
    replacesExisting?: boolean;
    type: number;
    window?: BudgetWindow | null;
}

export interface LimitCommit {
    limit: number;
    /**
     * False when untouched: an existing limit must stand as stored, because the screen shows it converted into
     * the ledger's currency and writing that back would restate a EUR 100 budget as USD 111.
     */
    limitChanged: boolean;
    type: number;
}

interface BudgetLimitBodyProps {
    calendar: { firstDayOfMonth: number; firstWeekday: number };
    contributions: readonly ExpenseContribution[];
    currency: string;
    nowMs: number;
    onCommit: (commit: LimitCommit) => void;
    target: LimitTarget;
}

export function BudgetLimitBody({ target, contributions, currency, nowMs, calendar, onCommit }: BudgetLimitBodyProps) {
    const t = useTranslation();
    const { language } = useLanguage();
    const zone = useLedgerZone(useDatabase());
    const haptics = useHaptics();
    const limitCurrency = target.currency ?? currency;
    const money = (value: number) => formatAmount(value, currency, false, language);
    const [type, setType] = useState(target.type);
    const [pickingPeriod, setPickingPeriod] = useState(false);
    const [typingAsked, setTyping] = useState(false);
    // The plot measures the limit against spending, which takes one currency.
    const typing = typingAsked || target.currency !== undefined;
    const minorUnits = minorUnitsFor(limitCurrency);

    const periodStart = startOfPeriod(new Date(nowMs), type, calendar, zone);
    const window =
        type === target.type && target.window
            ? target.window
            : budgetWindow(periodStart, periodEnd(periodStart, type, zone), zone);

    const { categoryId } = target;
    const spentIn = categoryId
        ? (start: Date, end: Date) => spentForCategory(contributions, categoryId, start, lastMsBefore(end))
        : (start: Date, end: Date) => spentForMain(contributions, start, lastMsBefore(end));

    const since = earliestDate(contributions);
    const evidence = typicalSpend({ current: window, since, spentIn, type });

    const burndown = buildBurndown(contributions, {
        categoryId: target.categoryId,
        limit: 0,
        now: new Date(nowMs),
        window,
    });

    const sampleSize = purchasesToward(contributions, target.categoryId).filter(
        ({ date }) => date.getTime() >= window.start.getTime() && date.getTime() <= nowMs
    ).length;

    const [opening] = useState(
        () => target.limit ?? evidence.typical ?? suggestedLimit(burndown.points.at(-1)?.spent ?? 0)
    );
    const [limit, setLimit] = useState(opening);
    const [entry, setEntry] = useState(() =>
        target.currency === undefined ? wholeUnitsToNumpad(opening) : numberToNumpad(opening, minorUnits)
    );
    // The saved cents have to show here, or a save would change an amount the user never saw.
    const showCents = target.currency !== undefined && !Number.isInteger(limit);

    const commit = () => {
        if (limit <= 0) {
            setTyping(true);
            return;
        }
        onCommit({ limit, limitChanged: limit !== target.limit, type });
    };

    const typeLimit = (next: string) => {
        setEntry(next);
        setLimit(numpadToNumber(next));
    };

    const dragLimit = (next: number) => {
        setLimit(next);
        setEntry(wholeUnitsToNumpad(next));
    };

    const periodPhrase = t(budgetPeriodCadence(type));
    // An anchor on the 15th makes "August" a lie about a window that ends in September.
    const windowLabel =
        type === BUDGET_TYPE.month && zonedCalendar(zone).parts(window.start.getTime()).date === 1
            ? monthLongTitle(window.start, language, zone)
            : budgetWindowLabel(window, type, language);

    return (
        <View>
            <View className="px-5">
                <Sentence
                    slots={{
                        period: (
                            <Pressable
                                accessibilityRole="button"
                                accessibilityState={{ expanded: pickingPeriod }}
                                onPress={() => setPickingPeriod((open) => !open)}
                            >
                                <Text className={cn(STATED, "text-tint", "border-tint border-b-[1.5px]")}>
                                    {periodPhrase}
                                </Text>
                            </Pressable>
                        ),
                        scope: (
                            <StatedScope
                                color={target.color ?? null}
                                emoji={target.emoji ?? null}
                                icon={target.icon ?? null}
                                name={target.name}
                                tile={Boolean(target.categoryId)}
                            />
                        ),
                    }}
                    template={t("budgets.sheet.stated")}
                    textClassName={STATED}
                />

                {pickingPeriod ? (
                    <Animated.View className="flex-row flex-wrap gap-2 pt-3.5" entering={revealEntering()}>
                        <PeriodPills
                            onChange={(period) => {
                                haptics("selection");
                                setType(period);
                                setPickingPeriod(false);
                            }}
                            type={type}
                        />
                    </Animated.View>
                ) : null}

                <View className="flex-row items-baseline justify-between pt-3">
                    <Pressable
                        accessibilityLabel={t("budgets.sheet.editLimitA11y")}
                        accessibilityRole="button"
                        accessibilityValue={
                            target.currency
                                ? {
                                      text: `${formatAmount(limit, target.currency, showCents, language)} ${target.currency}`,
                                  }
                                : undefined
                        }
                        className="flex-row items-baseline gap-2"
                        onPress={() => setTyping((open) => !open)}
                    >
                        <HeroNumber amount={limit} code={limitCurrency} showCents={showCents} sign="" size={40} still />
                        {/* Many currencies share a symbol, and here it is not the ledger's. */}
                        {target.currency ? (
                            <Text className="text-subtle text-label font-sans-semibold">{target.currency}</Text>
                        ) : null}
                    </Pressable>
                    <MonoLabel>
                        {evidence.typical === null
                            ? t("budgets.sheet.tapToType").toUpperCase()
                            : t("budgets.sheet.typical", {
                                  amount: money(evidence.typical),
                              }).toUpperCase()}
                    </MonoLabel>
                </View>
            </View>

            {typing ? (
                // Keyed per branch: both are an `Animated.View` in one slot, so without a key the entrance never runs.
                <Animated.View className="px-5 pt-4" entering={revealEntering()} key="pad">
                    <AmountNumpad
                        code={limitCurrency}
                        minorUnits={minorUnits}
                        onChange={typeLimit}
                        showDisplay={false}
                        value={entry}
                    />
                </Animated.View>
            ) : (
                <Animated.View className="pt-4" entering={revealEntering()} key="plot">
                    {/* Remounted per cadence: the plot freezes its axis at mount. */}
                    <BudgetLimitPicker
                        burndown={burndown}
                        currency={currency}
                        exact={!leavesMoneyOut(contributions, target.categoryId, window.start, new Date(nowMs))}
                        history={evidence.history}
                        key={type}
                        limit={limit}
                        nowMs={nowMs}
                        onLimit={dragLimit}
                        periodPhrase={periodPhrase}
                        sampleSize={sampleSize}
                        window={window}
                        windowLabel={windowLabel}
                    />
                </Animated.View>
            )}

            <View className="px-5 pt-5">
                {target.replacesExisting ? (
                    <Text className="text-footnote text-muted pb-3">{t("budgets.sheet.singleton")}</Text>
                ) : null}
                {/* Never inert: a zero limit opens the numpad instead. */}
                <SheetCommitButton
                    label={t("budgets.picker.commit", {
                        amount: formatAmount(limit, limitCurrency, showCents, language),
                    })}
                    onPress={commit}
                />
            </View>
        </View>
    );
}
